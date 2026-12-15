import { it, expect, describe } from "vitest";
import { address } from "@solana/kit";
import { FailedTransactionMetadata, type LiteSVM } from "litesvm";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import { FLASH, PY, Q, US, JL } from "../src/settlement/ids";
import {
  lender,
  borrower,
  instructions,
  lu,
} from "../src/settlement/instructions";
import { fingerprint, guard, state } from "../src/settlement/state";
import {
  dryLoop,
  approve,
  execute,
  frozen,
  ordinary,
  plan,
  prepare,
  run,
} from "../src/settlement/runner";
import { provision } from "../src/settlement/fixture";
import { burnFor, compile, decode, reserve } from "../src/settlement/vm";

const u = 15_990_000_000n;
for (const mode of ["dry", "seeded"] as const)
  describe(mode, () => {
    it("rejects ordinary 16k with KLend 6008", () => {
      expect(ordinary(mode)).toMatchObject({
        ordinaryRedeemError: "InsufficientLiquidity",
        initialHash: frozen[mode],
        code: 6008,
      });
    });
    it("settles one signed flash v0, checks both vaults and exact debts", () => {
      const r = run(mode, u, "flash");
      expect(r.flashExitSuccess).toBe(true);
      expect(r.txBytes).toBeLessThanOrEqual(1232);
      expect(r.computeUnits).toBeLessThanOrEqual(1400000);
      expect(r.health.factor).toBeGreaterThan(1);
      expect(r.pre.cashPYUSD).toBe(mode === "dry" ? "0" : "9917000000");
      expect(r.delta).toMatchObject({
        cashMain: "0",
        vaultMain: "0",
        cashPYUSD: "0",
        vaultPY: "0",
        collateralJLP: "0",
        lenderUSDC: String(u),
        debtUSDC: String(u),
        debtPYUSD: String(-Q),
        claimValue: String(-Q),
        cPYUSD: "-14074545444",
      });
      expect(r.trace.join(" ")).toMatch(
        /FlashBorrow.*RepayObligation.*RedeemReserve.*FlashRepay.*BorrowObligation.*SetStakeDelegated/,
      );
    });
    it("forces only final checked transfer to fail after farms, restores raw accounts", () => {
      const r = run(mode, u, "rollback");
      expect(r.forcedLastTransferRollback).toBe(true);
      expect(r.pre).toEqual(r.post);
      expect(r.trace.at(-1)).toContain("insufficient funds");
    });
  });
it("smaller control succeeds from identical seeded state", () => {
  expect(ordinary("seeded", 4_000_000_000n)).toMatchObject({
    received: "4000000000",
    initialHash: frozen.seeded,
  });
});
it("two exact passes settle to the same state as flash", () => {
  const r = run("seeded", u, "loop");
  expect(r.post).toEqual(run("seeded", u, "flash").post);
  expect(r.trace.filter((l) => l.includes("RedeemReserve"))).toHaveLength(2);
  expect(r.trace.join(" ")).not.toContain("Flash");
});
it("rejects zero seed and independently observes KLend reject the first 8k leg", () => {
  expect(() => prepare("dry", u, "loop")).toThrow(/seed/);
  expect(dryLoop(u).code).toBe(6008);
});
it("fully closes the last debt unit without an all-balance sentinel", () => {
  const vm = provision("seeded", true);
  const p = plan(vm, u, "flash");
  p.tx.sign([lender, borrower]);
  const r = execute({
    ...p,
    vm,
    mode: "seeded",
    initialHash: fingerprint(vm),
    method: "flash",
    u,
  });
  expect(r.post.debtPYUSD).toBe("0");
});
it.each(["borrower", "lender"] as const)("requires %s signature", (missing) => {
  const p = prepare("dry", u, "flash");
  approve(p.tx, p.messageHash, missing === "borrower" ? "lender" : "borrower");
  expect(() => p.vm.sendTransaction(decode(p.tx))).toThrow(/signature|signed/i);
  expect(fingerprint(p.vm)).toBe(p.initialHash);
});
it("rejects a changed signed message and duplicate", () => {
  const p = prepare("dry", u, "flash");
  p.tx.sign([lender, borrower]);
  const ix = p.tx.message.compiledInstructions.at(-1)!;
  ix.data[1] ^= 1;
  expect(() => execute(p)).toThrow(/message changed/);
  ix.data[1] ^= 1;
  execute(p);
  expect(() => execute(p)).toThrow(/state changed/);
  const replay = p.vm.sendTransaction(decode(p.tx));
  expect(replay.toString()).toContain("AlreadyProcessed");
});
it("binds the current blockhash", () => {
  const p = prepare("dry", u, "flash");
  p.vm.expireBlockhash();
  expect(() => execute(p)).toThrow(/message changed/);
});
it.each([
  ["mint", 0],
  ["owner", 32],
] as const)("rejects wrong %s", (kind, offset) => {
  const vm = provision("dry");
  const acc = vm.getAccount(lu);
  if (!acc.exists) throw Error("missing ATA");
  const data = Buffer.from(acc.data);
  data[offset] ^= 1;
  vm.setAccount({ ...acc, data });
  expect(() => guard(vm, u, true)).toThrow(new RegExp(kind));
});
it("rejects missing USDC liquidity and unhealthy LTV", () => {
  const vm = provision("dry");
  expect(() => guard(vm, 2_000_000_000_000n, true)).toThrow(/USDC liquidity/);
  expect(() => guard(vm, 60_000_000_000n, true)).toThrow(/LTV/);
});
it("rejects stale oracle clock", () => {
  const vm = provision("dry");
  const clock = vm.getClock();
  clock.unixTimestamp += 3600n;
  vm.setClock(clock);
  expect(() => guard(vm, u, true)).toThrow(/stale oracle/);
});
// Adverse inputs only. Never change config in a success test.
function damage(vm: LiteSVM, key: string, change: (r: Reserve) => void) {
  const acc = vm.getAccount(address(key));
  if (!acc.exists) throw Error("missing reserve");
  const r = reserve(vm, key);
  change(r);
  const data = Buffer.from(acc.data);
  Reserve.layout.encode(r, data, 8);
  vm.setAccount({ ...acc, data });
}
it.each([PY, US, FLASH])("refuses queued claim %s", (key) => {
  const vm = provision("dry");
  damage(vm, key, (r) => r.withdrawQueue.queuedCollateralAmount.iaddn(1));
  expect(() => guard(vm, u, true)).toThrow(/queue/);
});
it("rejects nonzero bridge fee and exhausted caps", () => {
  const vm = provision("dry");
  damage(vm, US, (r) => r.config.borrowLimit.imuln(0));
  expect(() => guard(vm, u, true)).toThrow(/borrow cap/);
  damage(vm, FLASH, (r) => r.config.fees.flashLoanFeeSf.iaddn(1));
  expect(() => guard(vm, u, true)).toThrow(/flash unavailable/);
});
it.each(["repay", "redeem"])("one base unit short on %s rolls back", (leg) => {
  const vm = provision("dry");
  const pre = state(vm);
  const i = instructions(vm);
  const { tx } = compile(vm, lender, [
    i.flashBorrow,
    i.refresh(PY),
    i.refresh(JL),
    i.refreshDebt(PY),
    i.repay(leg === "repay" ? Q - 1n : Q),
    i.redeem(burnFor(reserve(vm, PY), Q) - (leg === "redeem" ? 1n : 0n)),
    i.flashRepay,
  ]);
  tx.sign([lender, borrower].slice(0, tx.message.header.numRequiredSignatures));
  const result = vm.sendTransaction(decode(tx));
  expect(result).toBeInstanceOf(FailedTransactionMetadata);
  expect(result.toString()).toMatch(
    leg === "repay" ? /InsufficientLiquidity/ : /insufficient funds/i,
  );
  expect(state(vm)).toEqual(pre);
});
