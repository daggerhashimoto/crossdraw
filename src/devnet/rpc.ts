import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  Connection,
  Keypair,
  VersionedTransaction,
  type BlockhashWithExpiryBlockHeight,
  type AddressLookupTableAccount,
} from "@solana/web3.js";
import { KLEND, FARMS } from "../settlement/ids";
import { pk, compileV0, type Ix } from "../settlement/packet";

export async function devnet() {
  const connection = new Connection(
    process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com",
    "confirmed",
  );
  assert.equal(
    await connection.getGenesisHash(),
    "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    "Expected Solana Devnet",
  );
  const programs = await connection.getMultipleAccountsInfo([
    pk(KLEND),
    pk(FARMS),
  ]);
  assert(
    programs.every((p) => p?.executable),
    "Missing Devnet programs",
  );
  return connection;
}

export function authority() {
  const file =
    process.env.DEVNET_AUTHORITY_KEYPAIR ||
    process.env.DEVNET_KEYPAIR_PATH ||
    resolve(homedir(), ".config/solana/id.json");
  if (!existsSync(file)) return;
  try {
    return Keypair.fromSecretKey(
      Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))),
    );
  } catch {
    throw Error("Cannot load Devnet authority");
  }
}

export async function simulate(
  c: Connection,
  tx: VersionedTransaction,
  sigVerify = true,
) {
  const { value } = await c.simulateTransaction(tx, {
    sigVerify,
    commitment: "confirmed",
  });
  if (value.err)
    throw Error(
      JSON.stringify(value.err) + "\n" + value.logs?.slice(-14).join("\n"),
    );
  return value;
}
export function checkHeight(height: number, lastValidBlockHeight: number) {
  assert(
    Number.isSafeInteger(lastValidBlockHeight) &&
      height <= lastValidBlockHeight,
    "Blockhash expired. Assemble again.",
  );
}
export async function publish(
  c: Connection,
  tx: VersionedTransaction,
  lifetime: BlockhashWithExpiryBlockHeight,
  intent?: { expires: number; submitted: (signature: string) => void },
) {
  assert.equal(
    tx.message.recentBlockhash,
    lifetime.blockhash,
    "Blockhash mismatch",
  );
  await simulate(c, tx);
  checkHeight(await c.getBlockHeight(), lifetime.lastValidBlockHeight);
  if (intent)
    assert(Date.now() < intent.expires, "Intent expired before broadcast");
  const signature = await c.sendRawTransaction(tx.serialize(), {
    preflightCommitment: "confirmed",
    maxRetries: 5,
  });
  intent?.submitted(signature);
  for (let i = 0; i < 100; i++) {
    const status = (await c.getSignatureStatus(signature)).value;
    if (status?.err) throw Error(signature + " " + JSON.stringify(status.err));
    if (
      status?.confirmationStatus === "confirmed" ||
      status?.confirmationStatus === "finalized"
    )
      return signature;
    if (!status && i % 5 === 4)
      checkHeight(await c.getBlockHeight(), lifetime.lastValidBlockHeight);
    await sleep(650);
  }
  throw Error("Check confirmation for " + signature);
}
export async function send(
  c: Connection,
  payer: Keypair,
  steps: Ix[],
  signers: Keypair[] = [],
  tables: AddressLookupTableAccount[] = [],
) {
  const lifetime = await c.getLatestBlockhash();
  const { tx } = compileV0(payer.publicKey, lifetime.blockhash, tables, steps);
  tx.sign([payer, ...signers]);
  return publish(c, tx, lifetime);
}
