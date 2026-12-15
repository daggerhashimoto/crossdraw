import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  PublicKey,
  TransactionInstruction,
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { Instruction } from "@solana/kit";
import type { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";

export const hash = (b: Uint8Array | string) =>
  createHash("sha256").update(b).digest("hex");
export const pk = (s: string) => new PublicKey(s);
export const big = (v: { toString(): string }) => BigInt(v.toString());
export const SF = 1n << 60n;
export function totalSf(r: Reserve) {
  const l = r.liquidity;
  return (
    big(l.totalAvailableAmount) * SF +
    big(l.borrowedAmountSf) -
    big(l.accumulatedProtocolFeesSf) -
    big(l.accumulatedReferrerFeesSf) -
    big(l.pendingReferrerFeesSf)
  );
}
export function burnFor(r: Reserve, q: bigint) {
  const total = totalSf(r),
    supply = big(r.collateral.mintTotalSupply) * SF;
  const burn = (q * supply + total - 1n) / total;
  assert.equal((burn * total) / supply, q, "cannot redeem exactly");
  return burn;
}
export type Ix = TransactionInstruction | Instruction;
export function web3(ix: Ix) {
  if (ix instanceof TransactionInstruction) return ix;
  return new TransactionInstruction({
    programId: pk(ix.programAddress),
    keys: (ix.accounts ?? []).map((m) => ({
      pubkey: pk(m.address),
      isSigner: m.role >= 2,
      isWritable: (m.role & 1) === 1,
    })),
    data: Buffer.from(ix.data ?? []),
  });
}
export function compileV0(
  payerKey: PublicKey,
  recentBlockhash: string,
  tables: AddressLookupTableAccount[],
  steps: Ix[],
) {
  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1400000 }),
    ...steps.map(web3),
  ];
  const msg = new TransactionMessage({
    payerKey,
    recentBlockhash,
    instructions,
  }).compileToV0Message(tables);
  const keys = msg.getAccountKeys({ addressLookupTableAccounts: tables });
  assert(keys.length <= 64, "too many accounts");
  const tx = new VersionedTransaction(msg);
  assert(tx.serialize().length <= 1232, "packet overflow");
  return {
    tx,
    keys: Array.from({ length: keys.length }, (_, i) =>
      keys.get(i)!.toBase58(),
    ),
  };
}
