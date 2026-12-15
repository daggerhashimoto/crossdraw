import assert from "node:assert/strict";
import { address } from "@solana/kit";
import type { LiteSVM } from "litesvm";
import {
  FLASH,
  JL,
  PY,
  US,
  Q,
  PYUSD,
  USDC,
  JLP,
  MAIN,
  JLP_MARKET,
  KLEND,
  FARMS,
} from "./ids";
import {
  lp,
  bp,
  lu,
  bu,
  bj,
  borrower,
  lender,
  instructions,
  obligationKey,
  tokenProgramFor,
} from "./instructions";
import {
  big,
  balance,
  hash,
  obligation,
  pk,
  raw,
  reserve,
  SF,
  sha256,
  source,
  totalSf,
  burnFor,
} from "./vm";

function debt(vm: LiteSVM, key: string) {
  const leg = obligation(vm, obligationKey).borrows.find(
    (b) => b.borrowReserve === key,
  );
  const sf = leg ? big(leg.borrowedAmountSf) : 0n;
  assert.equal(sf % SF, 0n, "fractional debt outside same-slot fixture");
  return sf / SF;
}
export function state(vm: LiteSVM) {
  const { lc } = instructions(vm);
  const py = reserve(vm, PY),
    us = reserve(vm, US),
    f = reserve(vm, FLASH),
    j = reserve(vm, JL);
  const o = obligation(vm, obligationKey);
  const cash = (r: typeof py) => {
    const value = balance(vm, r.liquidity.supplyVault);
    assert(value >= big(r.liquidity.totalAvailableAmount));
    return big(r.liquidity.totalAvailableAmount);
  };
  const queue = (r: typeof py) => big(r.withdrawQueue.queuedCollateralAmount);
  const claim = balance(vm, lc);
  return {
    cPYUSD: claim,
    claimValue:
      (claim * totalSf(py)) / (big(py.collateral.mintTotalSupply) * SF),
    cSupply: big(py.collateral.mintTotalSupply),
    lenderPYUSD: balance(vm, lp),
    lenderUSDC: balance(vm, lu),
    borrowerPYUSD: balance(vm, bp),
    borrowerUSDC: balance(vm, bu),
    debtPYUSD: debt(vm, PY),
    debtUSDC: debt(vm, US),
    collateralJLP: big(o.deposits[0].depositedAmount),
    collateralVault: balance(vm, j.collateral.supplyVault),
    walletJLP: balance(vm, bj),
    cashPYUSD: cash(py),
    cashUSDC: cash(us),
    cashMain: cash(f),
    vaultPY: balance(vm, py.liquidity.supplyVault),
    vaultUS: balance(vm, us.liquidity.supplyVault),
    vaultMain: balance(vm, f.liquidity.supplyVault),
    queuePY: queue(py),
    queueUS: queue(us),
    queueMain: queue(f),
    feesMain: balance(vm, f.liquidity.feeVault),
    feesUS: balance(vm, us.liquidity.feeVault),
    feesPY: balance(vm, py.liquidity.feeVault),
    reservePYDebtSf: big(py.liquidity.borrowedAmountSf),
    reserveUSDebtSf: big(us.liquidity.borrowedAmountSf),
    mainDebtSf: big(f.liquidity.borrowedAmountSf),
  };
}
export type State = ReturnType<typeof state>;
export function fingerprint(vm: LiteSVM) {
  const { farmJL, farmUS, lc } = instructions(vm);
  const keys = [
    ...Object.keys(source.accounts),
    obligationKey,
    farmJL,
    farmUS,
    lp,
    bp,
    lu,
    bu,
    bj,
    lc,
  ];
  return hash(
    JSON.stringify([
      sha256,
      ...keys.map((k) => {
        const acc = vm.getAccount(address(k));
        assert(acc.exists, k);
        return [
          k,
          acc.programAddress,
          String(acc.lamports),
          hash(Buffer.from(acc.data)),
        ];
      }),
    ]),
  );
}
// A borrow marks the obligation stale. Revalue each leg directly from its
// post-transaction base units and the same-slot KLend price and borrow factor.
export function health(vm: LiteSVM) {
  const o = obligation(vm, obligationKey);
  const adjusted = [PY, US].reduce((sum, key) => {
    const r = reserve(vm, key);
    return (
      sum +
      debt(vm, key) *
        big(r.liquidity.marketPriceSf) *
        big(r.config.borrowFactorPct)
    );
  }, 0n);
  const scale = 100_000_000n;
  return {
    factor: Number(big(o.unhealthyBorrowValueSf) * scale) / Number(adjusted),
    marginUsd:
      Number(big(o.allowedBorrowValueSf) * scale - adjusted) /
      Number(SF * scale),
    collateralUsd: Number(o.depositedValueSf.toString()) / Number(SF),
  };
}
export function rate(
  vm: LiteSVM,
  key: string,
  borrowChange = 0n,
  supplyChange = 0n,
) {
  const r = reserve(vm, key),
    curve = r.config.borrowRateCurve.points;
  const utilization =
    Number(big(r.liquidity.borrowedAmountSf) + borrowChange * SF) /
    Number(totalSf(r) + supplyChange * SF);
  const x = Math.min(10000, utilization * 10000);
  const idx = curve.findIndex((p, i) => i > 0 && p.utilizationRateBps >= x);
  const l = curve[idx - 1],
    h = curve[idx];
  const apr =
    (l.borrowRateBps +
      ((h.borrowRateBps - l.borrowRateBps) * (x - l.utilizationRateBps)) /
        (h.utilizationRateBps - l.utilizationRateBps)) /
    10000;
  return { utilization, apr, apy: Math.expm1(apr) };
}
export function guard(vm: LiteSVM, u: bigint, flash: boolean) {
  const { lc, farmUS, farmJL } = instructions(vm);
  const py = reserve(vm, PY),
    us = reserve(vm, US),
    f = reserve(vm, FLASH);
  const clock = vm.getClock();
  assert(u > 0n && u < 1n << 64n, "invalid fill");
  assert.equal(clock.slot, BigInt(source.slot), "stale slot");
  const o = obligation(vm, obligationKey);
  assert(
    o.owner === borrower.publicKey.toBase58() &&
      o.lendingMarket === JLP_MARKET &&
      o.deposits[0].depositReserve === JL &&
      o.elevationGroup === 0,
    "wrong obligation",
  );
  for (const key of [farmUS, farmJL]) {
    const farm = vm.getAccount(key);
    assert(farm.exists && farm.programAddress === FARMS, "missing farm");
  }
  for (const [key, mint] of [
    [PY, PYUSD],
    [US, USDC],
    [JL, JLP],
    ...(flash ? [[FLASH, PYUSD]] : []),
  ]) {
    const r = reserve(vm, key);
    const acc = vm.getAccount(address(key));
    assert(
      acc.exists &&
        acc.programAddress === KLEND &&
        r.lendingMarket === (key === FLASH ? MAIN : JLP_MARKET) &&
        r.liquidity.mintPubkey === mint &&
        r.liquidity.tokenProgram === tokenProgramFor(mint).toBase58(),
      "wrong reserve",
    );
    assert(r.withdrawQueue.queuedCollateralAmount.isZero(), "withdraw queue");
    assert(!r.config.status && !r.config.emergencyMode, "inactive reserve");
    if (key !== FLASH) {
      const age =
        clock.unixTimestamp - big(r.liquidity.marketPriceLastUpdatedTs);
      assert(
        age >= 0n && age <= big(r.config.tokenInfo.maxAgePriceSeconds),
        "stale oracle",
      );
    }
  }
  for (const [key, mint, wallet] of [
    [lc, py.collateral.mintPubkey, lender],
    [lp, PYUSD, lender],
    [lu, USDC, lender],
    [bp, PYUSD, borrower],
    [bu, USDC, borrower],
    [bj, JLP, borrower],
  ] as const) {
    const acc = vm.getAccount(address(key));
    assert(
      acc.exists && acc.programAddress === tokenProgramFor(mint).toBase58(),
      "wrong token program",
    );
    const d = raw(vm, key);
    assert(d.subarray(0, 32).equals(pk(mint).toBuffer()), "wrong mint");
    assert(
      d.subarray(32, 64).equals(wallet.publicKey.toBuffer()) &&
        !d.readUInt32LE(72) &&
        d[108] === 1,
      "wrong owner or delegated",
    );
    if (key !== lc)
      assert.equal(balance(vm, key), 0n, "unexpected wallet funding");
  }
  const s = state(vm);
  assert(
    !py.config.blockCtokenUsage &&
      s.cPYUSD >= burnFor(py, Q) &&
      s.debtPYUSD >= Q &&
      s.debtUSDC === 0n,
    "insufficient claim or debt",
  );
  assert(s.cashPYUSD < Q, "ordinary route available");
  if (flash)
    assert(
      f.config.fees.flashLoanFeeSf.isZero() && s.cashMain >= Q,
      "flash unavailable",
    );
  else assert(s.cashPYUSD >= Q / 2n, "no seed cash");
  assert(
    us.config.fees.originationFeeSf.isZero() && s.cashUSDC >= u,
    "USDC liquidity or fee",
  );
  assert(
    s.reserveUSDebtSf + u * SF <= big(us.config.borrowLimit) * SF &&
      big(us.borrowedAmountOutsideElevationGroup) + u <=
        big(us.config.borrowLimitOutsideElevationGroup),
    "borrow cap",
  );
  for (const [limit, amount] of [
    [us.config.debtWithdrawalCap, u],
    [py.config.depositWithdrawalCap, Q],
  ] as const) {
    if (!limit.configIntervalLengthSeconds.isZero())
      assert(
        big(limit.currentTotal) + amount <= big(limit.configCapacity),
        "withdrawal cap",
      );
  }
  const adjusted =
    (s.debtPYUSD - Q) *
      big(py.liquidity.marketPriceSf) *
      big(py.config.borrowFactorPct) +
    u * big(us.liquidity.marketPriceSf) * big(us.config.borrowFactorPct);
  assert(adjusted < big(o.allowedBorrowValueSf) * 100_000_000n, "LTV");
  return s;
}
