import assert from "node:assert/strict";
import { address } from "@solana/kit";
import { FailedTransactionMetadata, type LiteSVM } from "litesvm";
import { type VersionedTransaction } from "@solana/web3.js";
import { FARMS, PY, Q, JL, US } from "./ids";
import { flashSteps, memo } from "./builder";
import { lender, borrower, instructions, localMarkets } from "./instructions";
import {
  SF,
  burnFor,
  compile,
  decode,
  hash,
  reserve,
  sha256,
  source,
} from "./vm";
import { fingerprint, state, guard, health, rate, type State } from "./state";
import { provision, type Case } from "./fixture";

export type Method = "flash" | "loop" | "rollback";
export type Role = "lender" | "borrower";
export const frozen = {
  dry: "9ac6552d58bd42df05d2300ff23d26887fa012f40afa9619f991354234e30949",
  seeded: "ac9268f77930fa1b09d07a6f5d37efcbc44f5d77156a31b1ac5e8ec70e127efa",
};
export function plan(
  vm: LiteSVM,
  u: bigint,
  method: Method,
  intent = "deterministic-replay",
) {
  const pre = guard(vm, u, method !== "loop");
  return packetFor(vm, u, method, intent, pre);
}
function packetFor(
  vm: LiteSVM,
  u: bigint,
  method: Method,
  intent: string,
  pre: State,
) {
  const i = instructions(vm);
  const r = reserve(vm, PY);
  const burn = burnFor(r, method === "loop" ? Q / 2n : Q);
  const refresh = () => [i.refresh(PY), i.refresh(JL), i.refreshDebt(PY)];
  const pass = () => [i.redeem(burn), ...refresh(), i.repay(Q / 2n)];
  const remaining = pre.debtPYUSD > Q ? [PY] : [];
  const steps =
    method === "loop"
      ? [
          ...pass(),
          ...pass(),
          i.refresh(PY),
          i.refresh(US),
          i.refresh(JL),
          i.refreshDebt(...remaining),
          i.borrow(US, u),
        ]
      : flashSteps(i, localMarkets.reserves, burn, [PY], remaining, u);
  // Commit the local scenario and request to the two signatures. This
  // memo binds consent, it cannot enforce an economic postcondition.
  const commitment = hash(
    JSON.stringify([fingerprint(vm), String(u), method, intent]),
  );
  const packet = compile(vm, lender, [
    ...steps,
    memo(commitment),
    i.pay(method === "rollback" ? u + 1n : u),
  ]);
  assert.equal(packet.tx.message.header.numRequiredSignatures, 2);
  return {
    ...packet,
    intent,
    commitment,
    burn: burn * (method === "loop" ? 2n : 1n),
    pre,
    messageHash: hash(packet.tx.message.serialize()),
  };
}
// Negative control only. Submit the complete two-leg loop on an isolated
// empty reserve and require the first redemption to fail in KLend itself.
export function dryLoop(u: bigint) {
  const vm = provision("dry");
  assert.equal(fingerprint(vm), frozen.dry);
  const pre = state(vm);
  assert.equal(pre.cashPYUSD, 0n);
  const { tx, keys } = packetFor(vm, u, "loop", "zero-seed-control", pre);
  tx.sign([lender, borrower]);
  const result = vm.sendTransaction(decode(tx));
  assert(result instanceof FailedTransactionMetadata);
  const err = result.err();
  assert(typeof err === "object" && "index" in err && err.index === 1);
  const log = result
    .meta()
    .logs()
    .find((l) =>
      l.includes("Error Code: InsufficientLiquidity. Error Number: 6008."),
    );
  assert(log);
  assert.equal(fingerprint(vm), frozen.dry);
  return {
    mode: "dry",
    method: "loop",
    code: 6008,
    log,
    txBytes: tx.serialize().length,
    accounts: keys.length,
    computeUnits: Number(result.meta().computeUnitsConsumed()),
  };
}
export function approve(
  tx: VersionedTransaction,
  expected: string,
  role: Role,
) {
  assert.equal(hash(tx.message.serialize()), expected, "message changed");
  tx.sign([role === "lender" ? lender : borrower]);
}
export function prepare(
  mode: Case,
  u: bigint,
  method: Method,
  intent?: string,
) {
  const vm = provision(mode);
  const initialHash = fingerprint(vm);
  assert.equal(initialHash, frozen[mode], "state changed");
  return { vm, mode, initialHash, method, u, ...plan(vm, u, method, intent) };
}
type Prepared = ReturnType<typeof prepare>;
function strings(s: State) {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)]));
}
function difference(before: State, after: State) {
  const delta = { ...before };
  for (const k of Object.keys(delta) as (keyof State)[])
    delta[k] = after[k] - before[k];
  return delta;
}
function reconcile(pre: State, post: State, burn: bigint, u: bigint) {
  const d = difference(pre, post);
  const expected: Partial<State> = {
    cPYUSD: -burn,
    cSupply: -burn,
    claimValue: -Q,
    lenderUSDC: u,
    debtPYUSD: -Q,
    debtUSDC: u,
    cashUSDC: -u,
    vaultUS: -u,
    reservePYDebtSf: -Q * SF,
    reserveUSDebtSf: u * SF,
  };
  for (const k of Object.keys(d) as (keyof State)[])
    assert.equal(d[k], expected[k] ?? 0n, k);
}
function feeBalance(vm: LiteSVM) {
  return BigInt(vm.getBalance(address(lender.publicKey.toBase58()))!);
}
export function execute(p: Prepared) {
  const { vm, tx, method, initialHash, u, mode } = p;
  assert.equal(fingerprint(vm), initialHash, "state changed");
  const canonical = plan(vm, u, method, p.intent);
  assert.equal(
    hash(tx.message.serialize()),
    canonical.messageHash,
    "message changed",
  );
  const { pre, burn } = canonical;
  const wire = decode(tx);
  const beforeFee = feeBalance(vm);
  const sim = vm.simulateTransaction(wire);
  const rollback = method === "rollback";
  if (sim instanceof FailedTransactionMetadata) {
    assert(
      rollback &&
        sim.err().toString().includes("InstructionError") &&
        sim.meta().logs().includes("Program log: Error: insufficient funds"),
      sim.toString(),
    );
  } else assert(!rollback);
  // Only the explicit local fault-injection test sends a failed simulation.
  const result = vm.sendTransaction(wire);
  const failed = result instanceof FailedTransactionMetadata;
  const meta = failed ? result.meta() : result;
  const logs = meta.logs();
  const post = state(vm);
  assert(
    logs.includes("Program " + FARMS + " success") &&
      logs.includes(
        "Program log: RefreshObligationFarmsForReserve amount " +
          u +
          " slot " +
          source.slot,
      ),
    "missing debt farm update",
  );
  assert.equal(failed, rollback);
  if (failed) {
    const error = result.err();
    assert(
      typeof error === "object" &&
        "index" in error &&
        error.index === tx.message.compiledInstructions.length - 1,
      "failure was not last",
    );
    assert(logs.includes("Program log: Error: insufficient funds"));
    assert.deepEqual(post, pre);
    assert.equal(fingerprint(vm), initialHash, "rollback incomplete");
  } else {
    reconcile(pre, post, burn, u);
    assert(health(vm).marginUsd > 0);
  }
  const computeUnits = Number(meta.computeUnitsConsumed());
  const fee = beforeFee - feeBalance(vm);
  assert.equal(fee, 10000n);
  assert(computeUnits <= 1400000);
  const keys = canonical.keys;
  const topLevel = tx.message.compiledInstructions.map((ix, index) => ({
    index,
    program: keys[ix.programIdIndex],
    discriminator: Buffer.from(ix.data.subarray(0, 8)).toString("hex"),
  }));
  return {
    mode,
    method,
    slot: source.slot,
    snapshotHash: sha256,
    initialHash,
    messageHash: canonical.messageHash,
    commitment: canonical.commitment,
    transactionBase64: Buffer.from(tx.serialize()).toString("base64"),
    topLevel,
    signature: Buffer.from(meta.signature()).toString("hex"),
    txBytes: tx.serialize().length,
    accounts: keys.length,
    computeUnits,
    feeLamports: Number(fee),
    flashFee: Number(post.feesMain - pre.feesMain),
    flashExitSuccess: method === "flash" && !failed,
    forcedLastTransferRollback: rollback && failed,
    pre: strings(pre),
    post: strings(post),
    delta: strings(difference(pre, post)),
    health: health(vm),
    postRates: { PYUSD: rate(vm, PY), USDC: rate(vm, US) },
    trace: logs.filter(
      (l) =>
        l.includes("Instruction:") ||
        l.includes("Error:") ||
        l.includes("RefreshObligationFarmsForReserve"),
    ),
    writable: keys.filter((_, idx) => tx.message.isAccountWritable(idx)),
  };
}
export function run(mode: Case, u: bigint, method: Method) {
  const p = prepare(mode, u, method);
  approve(p.tx, p.messageHash, "lender");
  approve(p.tx, p.messageHash, "borrower");
  return execute(p);
}
export function ordinary(mode: Case, q = Q) {
  const vm = provision(mode);
  const initialHash = fingerprint(vm);
  assert.equal(initialHash, frozen[mode]);
  const pre = state(vm);
  const { tx } = compile(vm, lender, [
    instructions(vm).redeem(burnFor(reserve(vm, PY), q)),
  ]);
  tx.sign([lender]);
  const result = vm.sendTransaction(decode(tx));
  if (result instanceof FailedTransactionMetadata) {
    const log = result
      .meta()
      .logs()
      .find((l) =>
        l.includes("Error Code: InsufficientLiquidity. Error Number: 6008."),
      );
    assert(log, result.toString());
    assert.equal(fingerprint(vm), initialHash);
    return {
      mode,
      initialHash,
      ordinaryRedeemError: "InsufficientLiquidity",
      log,
      code: 6008,
      cash: pre.cashPYUSD.toString(),
      amount: String(q),
    };
  }
  const post = state(vm);
  assert.equal(post.lenderPYUSD - pre.lenderPYUSD, q);
  assert.equal(pre.cashPYUSD - post.cashPYUSD, q);
  return {
    mode,
    initialHash,
    ordinaryRedeemError: null,
    amount: String(q),
    received: String(post.lenderPYUSD),
  };
}
