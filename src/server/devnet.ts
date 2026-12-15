import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Connection } from "@solana/web3.js";
import { authority, devnet, checkHeight, publish } from "../devnet/rpc";
import { m, assemble, loadTable, reserves, telemetry } from "../devnet/market";
import { preparePosition } from "../devnet/prep";
import { receipt } from "../devnet/receipt";
import {
  mergeSignature,
  verifyIntent,
  walletKey,
  wire,
} from "../devnet/signing";
import type { Intent } from "../devnet/intent";
import { hash, pk } from "../settlement/packet";

type Prep = Awaited<ReturnType<typeof preparePosition>>;
type Session = {
  intent: Intent;
  signature: string;
  borrower?: string;
  busy?: boolean;
  packet?: Awaited<ReturnType<typeof assemble>>;
  sent?: string;
  receipt?: Awaited<ReturnType<typeof receipt>>;
  review?: boolean;
};
const sessions = new Map<string, Session>();
const pending = new Map<string, Prep & { expires: number }>();
let rpc: Promise<Connection> | undefined;

function localMint() {
  try {
    const key = authority();
    if (key?.publicKey.toBase58() === m.authority) return key;
  } catch {
    // An unreadable optional faucet key must not disable wallet settlement.
    return;
  }
}
async function status(c: Connection) {
  const [{ snapshot, slot }, table] = await Promise.all([
    reserves(c),
    loadTable(c),
  ]);
  return {
    ...telemetry(snapshot),
    slot,
    lut: table.key.toBase58(),
    faucet: !!localMint(),
  };
}
export type Status = Awaited<ReturnType<typeof status>>;
function view(s: Session) {
  const p = s.packet;
  return {
    intent: s.intent,
    signature: s.signature,
    borrower: s.borrower,
    sent: s.sent,
    receipt: s.receipt,
    review: s.review,
    packet:
      p && !s.sent
        ? {
            wire: wire(p.tx),
            messageHash: p.messageHash,
            lastValidBlockHeight: p.lifetime.lastValidBlockHeight,
            partial: p.tx.signatures[1].some(Boolean),
          }
        : undefined,
  };
}
export type SessionView = ReturnType<typeof view>;

async function discardExpiredPacket(c: Connection, s: Session) {
  const p = s.packet;
  if (!p || s.sent) return;
  const height = await c.getBlockHeight();
  if (height > p.lifetime.lastValidBlockHeight && s.packet === p && !s.sent) {
    s.packet = undefined;
    s.borrower = undefined;
  }
}
function string(value: unknown) {
  assert(typeof value === "string", "Missing input");
  return value;
}
export async function devnetApi(
  path: string,
  method: string,
  body: Record<string, unknown>,
) {
  const now = Date.now();
  for (const [id, p] of pending) if (p.expires <= now) pending.delete(id);
  for (const [id, s] of sessions)
    if (s.intent.expires + 3600000 < now) sessions.delete(id);
  const c = await (rpc ??= devnet().catch((e) => {
    rpc = undefined;
    throw e;
  }));
  if (method === "GET" && path === "status") return status(c);
  if (method === "POST" && path === "prep") {
    assert(pending.size < 64, "Too many pending preparations");
    assert(localMint(), "Devnet mint authority unavailable");
    const user = walletKey(body.user);
    assert(body.role === "lender" || body.role === "borrower", "Invalid role");
    const p = await preparePosition(c, user, body.role, true);
    const id = randomUUID();
    pending.set(id, { ...p, expires: now + 120000 });
    return {
      id,
      wire: wire(p.tx),
      messageHash: hash(p.tx.message.serialize()),
    };
  }
  if (method === "POST" && path === "prepare") {
    const id = string(body.id),
      p = pending.get(id),
      key = localMint();
    assert(p && key, "Position setup expired or unavailable");
    const tx = mergeSignature(
      p.tx,
      string(body.wire),
      p.tx.message.staticAccountKeys[0],
      hash(p.tx.message.serialize()),
    );
    pending.delete(id);
    await checkLifetime(c, p);
    tx.sign([key]);
    return { signature: await publish(c, tx, p.lifetime) };
  }
  if (method === "POST" && path === "intents") {
    const intent: Intent = {
      id: string(body.id),
      lender: string(body.lender),
      expires: Number(body.expires),
    };
    const signature = string(body.signature);
    verifyIntent(intent, signature, now);
    assert(
      !sessions.has(intent.id) && sessions.size < 200,
      "Duplicate or excess request",
    );
    const s = { intent, signature };
    sessions.set(intent.id, s);
    return view(s);
  }
  const match = /^intents\/([0-9a-f-]+)(?:\/(assemble|sign))?$/.exec(path);
  const s = match && sessions.get(match[1]);
  assert(s && match, "Unknown Devnet intent");
  if (method === "GET" && !match[2]) {
    if (!s.busy) await discardExpiredPacket(c, s);
    return view(s);
  }
  assert(
    method === "POST" && match[2] && !s.busy && !s.sent,
    "Request busy or closed",
  );
  s.busy = true;
  try {
    const commitment = verifyIntent(s.intent, s.signature);
    await discardExpiredPacket(c, s);
    if (match[2] === "assemble") {
      const borrower = walletKey(body.borrower);
      if (s.packet)
        assert(
          s.borrower === body.borrower &&
            !s.packet.tx.signatures[1].some(Boolean),
          "Already reserved",
        );
      else {
        s.packet = await assemble(c, pk(s.intent.lender), borrower, commitment);
        s.borrower = borrower.toBase58();
      }
    } else {
      const p = s.packet;
      assert(p && s.borrower, "Blockhash expired. Assemble again.");
      assert(
        body.messageHash === p.messageHash,
        "Review the current message hash",
      );
      await checkLifetime(c, p);
      const final = p.tx.signatures[1].some(Boolean);
      const signer = pk(final ? s.intent.lender : s.borrower);
      const tx = mergeSignature(p.tx, string(body.wire), signer, p.messageHash);
      verifyIntent(s.intent, s.signature);
      if (final) {
        // Lock this intent once RPC accepts the packet, even if later reads fail.
        try {
          const signature = await publish(c, tx, p.lifetime, {
            expires: s.intent.expires,
            submitted: (sig) => {
              s.sent = sig;
            },
          });
          s.receipt = await receipt(c, signature, { ...p, tx });
        } catch (error) {
          if (!s.sent) throw error;
          s.review = true;
        }
      } else p.tx = tx;
    }
    return view(s);
  } finally {
    s.busy = false;
  }
}
async function checkLifetime(c: Connection, p: Prep) {
  checkHeight(await c.getBlockHeight(), p.lifetime.lastValidBlockHeight);
}
