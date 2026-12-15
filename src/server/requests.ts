import { randomUUID } from "node:crypto";
import { defaults, price, type Intent } from "../pricing/recorded";
import { type Case } from "../settlement/fixture";
import { approve, execute, prepare, type Role } from "../settlement/runner";
import type { VersionedTransaction } from "@solana/web3.js";
import { sha256, source } from "../settlement/vm";

export function scenario(mode: unknown): Case {
  if (mode !== "seeded" && mode !== "dry") throw Error("Unknown cash scenario");
  return mode;
}
export function intent(body: Partial<Intent>): Intent {
  const { bountyBps, minUSDC, minUsd } = { ...defaults, ...body };
  return { bountyBps, minUSDC, minUsd };
}
function commitment(
  id: string,
  expires: number,
  mode: Case,
  input: Intent,
  quote: ReturnType<typeof price>,
) {
  return JSON.stringify([
    id,
    expires,
    mode,
    input,
    quote.quotedAt,
    quote.floor,
    quote.ceiling,
    quote.u,
  ]);
}
type RecordView = {
  id: string;
  mode: Case;
  input: Intent;
  created: number;
  expires: number;
  method: "flash" | "loop";
  messageHash: string;
  initialHash: string;
  snapshotHash: string;
  slot: number;
  approved: Role[];
  quote: ReturnType<typeof price>;
  receipt?: ReturnType<typeof execute> & {
    pricing: ReturnType<typeof price>;
    request: { id: string; expires: number; input: Intent };
  };
};
type Request = { view: RecordView; tx: VersionedTransaction };
export class Requests {
  private items = new Map<string, Request>();
  create(
    mode: Case,
    input: Intent,
    method: unknown = "flash",
    now = Date.now(),
  ) {
    if (method !== "flash" && method !== "loop") throw Error("Unknown method");
    for (const [k, { view }] of this.items)
      if (now > view.expires + 3600000) this.items.delete(k);
    if (this.items.size >= 200) throw Error("Request capacity reached");
    const quote = price(mode, input);
    const id = randomUUID(),
      expires = now + 300_000;
    const { tx, messageHash, initialHash } = prepare(
      mode,
      BigInt(quote.u),
      method,
      commitment(id, expires, mode, input, quote),
    );
    const view: RecordView = {
      id,
      mode,
      input,
      created: now,
      expires,
      method,
      messageHash,
      initialHash,
      slot: source.slot,
      snapshotHash: sha256,
      approved: [],
      quote,
    };
    this.items.set(view.id, { view, tx });
    return view;
  }
  private find(id: string) {
    const req = this.items.get(id);
    if (!req) throw Error("Unknown request");
    return req;
  }
  get(id: string) {
    return this.find(id).view;
  }
  sign(id: string, role: unknown, digest: unknown, now = Date.now()) {
    const { view, tx } = this.find(id);
    if (now >= view.expires) throw Error("Expired request · reprice");
    if (role !== "lender" && role !== "borrower") throw Error("Invalid role");
    if (view.receipt || view.approved.includes(role))
      throw Error("Already signed");
    if (digest !== view.messageHash) throw Error("Review the exact message");
    const q = price(view.mode, view.input);
    if (q.u !== view.quote.u) throw Error("Quote changed");
    const p = prepare(
      view.mode,
      BigInt(q.u),
      view.method,
      commitment(id, view.expires, view.mode, view.input, q),
    );
    if (p.initialHash !== view.initialHash || p.messageHash !== digest)
      throw Error("State changed");
    approve(tx, digest, role);
    if (view.approved.length === 1)
      view.receipt = {
        ...execute({ ...p, tx }),
        pricing: q,
        request: { id, expires: view.expires, input: view.input },
      };
    view.approved.push(role);
    return view;
  }
}
