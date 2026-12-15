import { type Radar, routes } from "./kamino";
import { mints, type Asset, type Book } from "../pricing/coingecko";
import {
  risk,
  collateralHistory,
  feed as checkedFeed,
} from "../pricing/engine";
import { USDC } from "../settlement/ids";
function asset(mint?: string) {
  return (Object.keys(mints) as Asset[]).find(
    (symbol) => mints[symbol] === mint,
  );
}
export function radar(
  universe: Radar,
  prices: Book,
  live: boolean,
  now: number,
) {
  const rows = routes(universe).map((r) => {
    const target =
      r.replacements.find((m) => m.mint === USDC) ?? r.replacements[0];
    const old = asset(r.debt.mint),
      next = asset(target.mint),
      collateral = asset(r.collateral?.mint);
    const feed = old && prices.assets[old];
    let screen = null,
      reason = "";
    try {
      if (!old || !next || !collateral)
        throw Error("Missing mapped collateral or pair");
      if (r.queue !== "0") throw Error("Withdraw queue");
      const asOf = live
        ? now
        : Math.max(
            now,
            ...[old, next, collateral].map(
              (s) => prices.assets[s]?.observed ?? 0,
            ),
          );
      const s = risk(prices, asOf, old, next, collateral);
      // A risk-only indication for a 30 bp mandate. A firm band additionally
      // requires a verified solo route, actual position and account headroom.
      if (s.stressBps > 30) throw Error("Stress exceeds 30 bp mandate");
      screen = { asOf, tail: s.p99, drawdown: s.dd7, band: [s.stressBps, 30] };
    } catch (e) {
      reason = (e as Error).message;
    }
    return {
      market: r.market,
      key: r.debt.key,
      symbol: r.debt.symbol,
      replacement: target.symbol,
      apy: r.debt.apy,
      targetApy: target.apy,
      free: r.free,
      util: r.debt.util,
      bridge: r.bridge,
      collateral: r.collateral?.symbol,
      depth: feed?.depth,
      volume: feed?.volume,
      screen,
      reason,
    };
  });
  const observations = Object.entries(prices.assets).map(([symbol, f]) => {
    const asOf = live ? now : f.observed;
    let history = null,
      reason = "";
    try {
      const { dd24, dd7, volatility, haircut } = collateralHistory(f, asOf);
      history = { dd24, dd7, volatility, haircut };
      if (haircut >= 0.3) reason = "Excessive stress";
    } catch (e) {
      reason = (e as Error).message;
    }
    try {
      checkedFeed(prices, symbol as Asset, asOf);
    } catch (e) {
      reason = (e as Error).message;
    }
    return {
      symbol,
      observed: f.observed,
      mint: f.mint,
      usd: f.usd,
      dex: f.dex,
      depth: f.depth,
      volume: f.volume,
      history,
      reason,
    };
  });
  return {
    observations,
    live,
    count: universe.universe.length,
    capturedAt: universe.capturedAt,
    priceAt: prices.asOf,
    rows,
  };
}
