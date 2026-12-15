import { Decimal } from "decimal.js";
import { mints, type Asset, type Book, type Feed } from "./coingecko";
import { validateVenue, type Venue } from "./routes";
import { Q } from "../settlement/ids";

const D = Decimal.clone({ precision: 48 });
const decimal = (v: bigint | number | string) => new D(String(v));
const up = (v: Decimal) => BigInt(v.ceil().toFixed());
const down = (v: Decimal) => BigInt(v.floor().toFixed());
const min = (...values: bigint[]) => values.reduce((a, b) => (a < b ? a : b));
const max = (...values: bigint[]) => values.reduce((a, b) => (a > b ? a : b));
const bps = (fraction: number) => fraction * 10_000;
const HOUR = 3600;
function requireData(ok: unknown, why: string): asserts ok {
  if (!ok) throw Error(why);
}
const valid = (v: number) => Number.isFinite(v) && v > 0;

export function feed(book: Book, name: Asset, now: number) {
  const f = book.assets[name];
  requireData(
    f &&
      f.mint === mints[name] &&
      [f.usd, f.dex, f.depth, f.volume, f.updated, f.traded, f.observed].every(
        valid,
      ) &&
      f.pool,
    "Missing CoinGecko evidence · " + name,
  );
  requireData(
    f.updated <= f.observed && f.traded <= f.observed,
    "Invalid observation time",
  );
  for (const ts of [f.updated, f.traded, f.observed])
    requireData(now >= ts && now - ts <= 600, "Stale CoinGecko feed · " + name);
  requireData(
    Math.abs(f.usd / f.dex - 1) <= 0.0075,
    "CoinGecko / DEX divergence · " + name,
  );
  requireData(
    f.depth >= 100_000 && f.volume >= 50_000,
    "Thin DEX pool · " + name,
  );
  return f;
}
function history(f: Feed, now: number) {
  const map = new Map<number, number>();
  // Do not count a moving partial candle or the extra current-price tick.
  requireData(Array.isArray(f.prices), "Missing price history");
  for (const [ts, p] of f.prices) {
    requireData(
      valid(ts) && valid(p) && ts <= Math.min(now, f.observed),
      "Invalid history",
    );
    if (ts % HOUR === 0) map.set(ts, p);
  }
  requireData(
    map.size >= 24 * 10 && now - Math.max(...map.keys()) <= 2 * HOUR,
    "Missing or stale hourly CoinGecko series",
  );
  return map;
}
function drawdown(values: [number, number][], hours: number) {
  let worst = 0;
  for (let i = 0; i < values.length; i++) {
    const [time, price] = values[i];
    for (let j = i - 1; j >= 0 && time - values[j][0] <= hours * HOUR; j--)
      worst = Math.max(worst, 1 - price / values[j][1]);
  }
  return worst;
}
export function risk(
  book: Book,
  now: number,
  old: Asset = "PYUSD",
  next: Asset = "USDC",
  pledge: Asset = "JLP",
) {
  const debt = feed(book, old, now),
    replacement = feed(book, next, now),
    collateral = feed(book, pledge, now);
  requireData(
    old !== next &&
      [debt, replacement].every((f) => Math.abs(f.usd - 1) <= 0.01),
    "Currency outside peg limit",
  );
  const a = history(debt, now),
    b = history(replacement, now);
  const cross = [...a]
    .filter(([ts]) => b.has(ts))
    .sort(([x], [y]) => x - y)
    .map(([ts, p]) => ({ ts, bps: bps(Math.abs(p / b.get(ts)! - 1)) }));
  requireData(
    cross.length >= 240 && now - cross.at(-1)!.ts <= 7200,
    "Insufficient synchronized history",
  );
  const sorted = cross.map((x) => x.bps).sort((x, y) => x - y);
  const percentile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
  const p95 = percentile(0.95),
    p99 = percentile(0.99),
    peak = sorted.at(-1)!;
  requireData(p99 < 100 && peak < 250, "Tail peg divergence");
  const { closes, dd24, dd7, volatility, haircut, daily7 } = collateralHistory(
    collateral,
    now,
  );
  requireData(haircut < 0.3, "Excessive collateral stress");
  const depth = Math.min(debt.depth, replacement.depth, collateral.depth);
  const volume = Math.min(debt.volume, replacement.volume, collateral.volume);
  const liquidityBps = Math.ceil(
    10 * Math.sqrt(Number(Q) / 1e6 / Math.min(depth, volume)),
  );
  const stressBps = Math.ceil(p99) + liquidityBps;
  return {
    p95,
    p99,
    peak,
    dd24,
    dd7,
    daily7,
    volatility,
    haircut,
    stressBps,
    depth,
    volume,
    cross,
    closes,
    debtPrice: debt.usd,
    replacementPrice: replacement.usd,
    collateralPrice: collateral.usd,
  };
}
export function collateralHistory(collateral: Feed, now: number) {
  requireData(
    Array.isArray(collateral.hour) && collateral.day?.length >= 7,
    "Missing daily collateral OHLCV",
  );
  const bars = collateral.hour
    .filter(([t]) => t + HOUR <= Math.min(now, collateral.observed))
    .sort(([t], [u]) => t - u);
  requireData(
    bars.length >= 240 && now - bars.at(-1)![0] < 3 * HOUR,
    "Missing or stale collateral OHLCV",
  );
  const closes = bars.map(([t, , high, low, v], i): [number, number] => {
    requireData(
      valid(v) &&
        low > 0 &&
        low <= v &&
        v <= high &&
        (!i || t > bars[i - 1][0]),
      "Invalid OHLCV",
    );
    return [t, v];
  });
  const returns = closes
    .slice(1)
    .flatMap(([t, v], i) =>
      t - closes[i][0] === HOUR ? [Math.log(v / closes[i][1])] : [],
    );
  requireData(returns.length >= 230, "Sparse collateral candles");
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const volatility = Math.sqrt(
    (returns.reduce((s, x) => s + (x - mean) ** 2, 0) / (returns.length - 1)) *
      8760,
  );
  const dd24 = drawdown(closes, 24),
    dd7 = drawdown(closes, 168);
  const days = collateral.day
    .filter(([t]) => t + 86400 <= Math.min(now, collateral.observed))
    .sort(([a], [b]) => a - b);
  requireData(
    days.length >= 8 &&
      now - days.at(-1)![0] < 3 * 86400 &&
      days.every((row) => valid(row[4])),
    "Missing or stale daily collateral OHLCV",
  );
  const daily7 = drawdown(
    days.map(([ts, , , , v]) => [ts, v]),
    168,
  );
  const haircut = Math.max(
    dd24,
    dd7,
    daily7,
    (2.33 * volatility) / Math.sqrt(365),
  );
  return { closes, dd24, dd7, daily7, volatility, haircut };
}
export type Terms = {
  minUSDC: bigint;
  minUsd: bigint;
  bountyBps: number;
  waitHours: number;
  opportunityApy: number;
  maxNewDebt: bigint;
  maxDebtUsd: bigint;
  collateralUnits: bigint;
  residualDebt: bigint;
  maxLtv: number;
  protocolLimit: bigint;
  oldApy: number;
  newApy: number;
  free: bigint;
  lenderFee: bigint;
  borrowerFee: bigint;
};
export function usdFloor(dollars: bigint, price: number) {
  requireData(valid(price) && dollars >= 0n, "Invalid USD bound");
  return up(decimal(dollars).div(price));
}
export function hardFloor(u: bigint, minimum: bigint, price: number) {
  requireData(u >= usdFloor(minimum, price), "Below hard USD floor");
  return decimal(u).mul(price).div(1e6).toFixed();
}
export function clear(book: Book, venue: Venue, t: Terms, now: number) {
  requireData(
    Number.isSafeInteger(now) && now >= book.asOf && now - book.asOf <= 600,
    "Stale book",
  );
  validateVenue(venue, now);
  const r = risk(book, now);
  requireData(
    [
      t.minUSDC,
      t.minUsd,
      t.maxNewDebt,
      t.maxDebtUsd,
      t.residualDebt,
      t.collateralUnits,
      t.protocolLimit,
      t.free,
      t.lenderFee,
      t.borrowerFee,
    ].every((n) => typeof n === "bigint" && n >= 0n && n < 1n << 64n) &&
      [t.oldApy, t.newApy, t.maxLtv].every(valid) &&
      t.maxLtv <= 0.84 &&
      Number.isInteger(t.bountyBps) &&
      t.bountyBps > 0 &&
      t.bountyBps <= 500 &&
      t.waitHours >= 0 &&
      t.waitHours <= 8760 &&
      t.opportunityApy >= 0 &&
      t.opportunityApy <= 1,
    "Invalid terms",
  );
  requireData(t.free < Q, "Ordinary withdrawal available");
  const face = decimal(Q).mul(r.debtPrice).div(r.replacementPrice);
  const hypothetical = BigInt(venue.sale.otherAmountThreshold);
  const opportunity = decimal(t.opportunityApy).mul(t.waitHours).div(8760);
  // Discount applies to the reference exit. The unavailable sale remains
  // visible but never masquerades as an executable lender outside option.
  const reservation = up(
    face
      .mul(10_000 - t.bountyBps)
      .div(10000)
      .div(opportunity.plus(1)),
  );
  const dollarMin = usdFloor(t.minUsd, r.replacementPrice);
  const floor = max(t.minUSDC, dollarMin, reservation) + t.lenderFee;
  const stressed = decimal(r.replacementPrice)
    .mul(10_000 + r.stressBps)
    .div(10000);
  const stressCap = down(decimal(t.maxDebtUsd).div(stressed));
  const collateral = decimal(t.collateralUnits)
    .mul(r.collateralPrice)
    .mul(t.maxLtv)
    .mul(decimal(1).minus(r.haircut));
  const remaining = decimal(t.residualDebt)
    .mul(r.debtPrice)
    .mul(1 + r.stressBps / 10000);
  const headroom = down(collateral.minus(remaining).div(stressed));
  // Credit solo for surplus PYUSD at a stressed price (round against us).
  const excess = BigInt(venue.solo.outAmount) - Q;
  const credit = up(
    decimal(excess)
      .mul(r.debtPrice)
      .div(r.replacementPrice)
      .mul(1 + r.stressBps / 10000),
  );
  const solo = BigInt(venue.solo.inAmount) - credit;
  const ceiling =
    min(
      solo - 1n,
      t.maxNewDebt,
      stressCap,
      headroom,
      t.protocolLimit,
      down(face) - 1n,
    ) - t.borrowerFee;
  requireData(
    floor <= ceiling,
    "No overlap · floor " + floor + " > ceiling " + ceiling,
  );
  const u = (floor + ceiling) / 2n;
  const rebate = solo - u - t.borrowerFee;
  hardFloor(u - t.lenderFee, t.minUsd, r.replacementPrice);
  const spread = t.oldApy - t.newApy;
  requireData(spread > 0, "Replacement APY no longer cheaper");
  const discount = (n: bigint) =>
    decimal(1).minus(decimal(n).div(face)).mul(10_000).toNumber();
  const annualSaving = face
    .mul(t.oldApy)
    .minus(decimal(u + t.borrowerFee).mul(t.newApy));
  const equivalentHours = decimal(rebate)
    .mul(8760)
    .div(annualSaving)
    .toNumber();
  const breakEvenHours = Decimal.max(0, decimal(u + t.borrowerFee).minus(face))
    .mul(8760)
    .div(annualSaving)
    .toNumber();
  return {
    verdict: "Cleared",
    u: String(u),
    floor: String(floor),
    ceiling: String(ceiling),
    reservation: String(reservation),
    dollarMin: String(dollarMin),
    hypothetical: String(hypothetical),
    saleAvailable: false,
    solo: String(solo),
    credit: String(credit),
    rebate: String(rebate),
    headroom: String(headroom),
    stressCap: String(stressCap),
    face: face.toFixed(2),
    discount: discount(u),
    band: [discount(ceiling), discount(floor)],
    equivalentHours,
    breakEvenHours,
    spread,
    oldApy: t.oldApy,
    newApy: t.newApy,
    risk: r,
  };
}
