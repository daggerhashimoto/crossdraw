import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiteSVM, Clock, FailedTransactionMetadata } from "litesvm";
import {
  PublicKey,
  Keypair,
  AddressLookupTableAccount,
  SYSVAR_CLOCK_PUBKEY,
  VersionedTransaction,
} from "@solana/web3.js";
import { address, lamports, getTransactionDecoder } from "@solana/kit";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import { Obligation } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Obligation.js";
import { TABLES } from "./ids";
import snapshot from "../../fixtures/mainnet-snapshot.json";

import { compileV0, hash, pk, type Ix } from "./packet";
export { hash, pk, big, SF, totalSf, burnFor, type Ix } from "./packet";
export const { sha256, ...source } = snapshot;
assert.equal(hash(JSON.stringify(source)), sha256, "snapshot changed");
const programs = source.programs.map((p) => {
  const bytes = readFileSync(p.file);
  assert.equal(hash(bytes), p.sha256, "program changed");
  return { id: address(p.id), bytes };
});
const tables = TABLES.map(
  (k) =>
    new AddressLookupTableAccount({
      key: pk(k),
      state: AddressLookupTableAccount.deserialize(
        Buffer.from(
          source.accounts[k as keyof typeof source.accounts].data,
          "base64",
        ),
      ),
    }),
);
export function load() {
  const vm = new LiteSVM()
    .withSigverify(true)
    .withBlockhashCheck(true)
    .withLogBytesLimit(64000n);
  for (const { id, bytes } of programs) vm.addProgram(id, bytes);
  for (const [key, account] of Object.entries(source.accounts)) {
    const data = Buffer.from(account.data, "base64");
    if (key === SYSVAR_CLOCK_PUBKEY.toBase58()) {
      vm.setClock(
        new Clock(
          data.readBigUInt64LE(),
          data.readBigInt64LE(8),
          data.readBigUInt64LE(16),
          data.readBigUInt64LE(24),
          data.readBigInt64LE(32),
        ),
      );
    } else
      vm.setAccount({
        address: address(key),
        lamports: lamports(BigInt(account.lamports)),
        programAddress: address(account.owner),
        data,
        space: BigInt(data.length),
        executable: false,
      });
  }
  return vm;
}
export function raw(vm: LiteSVM, key: string) {
  const a = vm.getAccount(address(key));
  assert(a.exists, "missing " + key);
  return Buffer.from(a.data);
}
export const reserve = (vm: LiteSVM, k: string) => Reserve.decode(raw(vm, k));
export const obligation = (vm: LiteSVM, k: string) =>
  Obligation.decode(raw(vm, k));
export const balance = (vm: LiteSVM, k: string) =>
  raw(vm, k).readBigUInt64LE(64);
export function compile(vm: LiteSVM, payer: Keypair, steps: Ix[]) {
  return compileV0(payer.publicKey, vm.latestBlockhash(), tables, steps);
}
export const decode = (tx: VersionedTransaction) =>
  getTransactionDecoder().decode(tx.serialize());
export function send(vm: LiteSVM, payer: Keypair, steps: Ix[]) {
  const { tx } = compile(vm, payer, steps);
  tx.sign([payer]);
  const res = vm.sendTransaction(decode(tx));
  if (res instanceof FailedTransactionMetadata)
    throw new Error(
      res.toString() + "\n" + res.meta().logs().slice(-12).join("\n"),
    );
  return res;
}
