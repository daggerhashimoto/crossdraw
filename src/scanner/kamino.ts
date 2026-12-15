import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import { MAIN, Q } from "../settlement/ids";

const api = "https://api.kamino.finance";
const stable = new Set([
  "PYUSD",
  "USDG",
  "USDC",
  "USDT",
  "USDe",
  "CASH",
  "USDS",
]);
export type Market = { name: string; lendingMarket: string };
type Metric = {
  reserve: string;
  liquidityToken: string;
  liquidityTokenMint: string;
  maxLtv: string;
  borrowApy: string;
  totalSupply: string;
  totalBorrow: string;
  totalSupplyUsd: string;
};
type Stats = {
  token: string;
  status: string;
  oracleStatus: string;
  actualAvailableLiquidity: string;
  borrowLimit: string;
  borrowApy: { current: string };
  utilization: { current: string };
};
type Raw = { market: string; reserves: { pubkey: string; data: string }[] };
async function get<T>(path: string): Promise<T> {
  const r = await fetch(api + path, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error("Kamino " + r.status + " " + path);
  return r.json() as Promise<T>;
}
async function pool<T, U>(list: T[], task: (a: T) => Promise<U>) {
  const out: U[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (next < list.length) {
        const index = next++;
        out[index] = await task(list[index]);
      }
    }),
  );
  return out;
}
export async function scan() {
  const markets = await get<Market[]>("/v2/kamino-market");
  const groups = await pool(markets, async ({ name, lendingMarket }) => ({
    name,
    lendingMarket,
    metrics: await get<Metric[]>(
      "/kamino-market/" + lendingMarket + "/reserves/metrics",
    ),
  }));
  const watchSet = new Set<string>();
  for (const group of groups) {
    const stables = group.metrics.filter((m) => stable.has(m.liquidityToken));
    if (
      group.lendingMarket === MAIN ||
      stables.some(
        (m) => +m.totalBorrow >= 0.9 * +m.totalSupply && +m.totalSupply > 0,
      )
    )
      for (const m of stables) watchSet.add(m.reserve);
  }
  const watch = [...watchSet];
  const stats = await pool(watch, (k) =>
    get<Stats>("/reserves/" + k + "/stats"),
  );
  const map = new Map(watch.map((k, i) => [k, stats[i]]));
  const configs = new Map<string, Reserve>();
  const active = groups.filter((g) =>
    g.metrics.some((m) => watchSet.has(m.reserve)),
  );
  await pool(active, async (g) => {
    const data = await get<Raw[]>(
      "/kamino-market/reserves/account-data?markets=" + g.lendingMarket,
    );
    for (const r of data.flatMap((s) => s.reserves))
      if (watchSet.has(r.pubkey))
        configs.set(r.pubkey, Reserve.decode(Buffer.from(r.data, "base64")));
  });
  const universe = groups.map(({ name, lendingMarket, metrics }) => ({
    name,
    lendingMarket,
    reserves: metrics.map((m) => {
      const s = map.get(m.reserve),
        r = configs.get(m.reserve);
      if (
        s &&
        (!r ||
          s.token !== m.liquidityTokenMint ||
          r.liquidity.mintPubkey !== s.token ||
          r.lendingMarket !== lendingMarket)
      )
        throw Error("reserve identity mismatch " + m.reserve);
      return {
        symbol: m.liquidityToken,
        mint: m.liquidityTokenMint,
        key: m.reserve,
        maxLtv: +m.maxLtv,
        supplyUsd: +m.totalSupplyUsd,
        apy: +(s?.borrowApy.current ?? m.borrowApy),
        util: s
          ? +s.utilization.current
          : +m.totalSupply > 0
            ? +m.totalBorrow / +m.totalSupply
            : 0,
        terms:
          s && r
            ? {
                active:
                  s.status === "Active" &&
                  s.oracleStatus === "live" &&
                  !r.config.emergencyMode &&
                  r.config.status === 0,
                free: +s.actualAvailableLiquidity,
                availableOnChain:
                  Number(r.liquidity.totalAvailableAmount.toString()) /
                  10 ** r.liquidity.mintDecimals.toNumber(),
                borrowLimit: +s.borrowLimit,
                borrowed: +m.totalBorrow,
                queue: r.withdrawQueue.queuedCollateralAmount.toString(),
                flashFeeSf: r.config.fees.flashLoanFeeSf.toString(),
              }
            : null,
      };
    }),
  }));
  return { source: api, capturedAt: new Date().toISOString(), universe };
}
export type Radar = Awaited<ReturnType<typeof scan>>;
export function routes(data: Radar) {
  const main = data.universe.find((m) => m.lendingMarket === MAIN)!;
  const size = Number(Q) / 1e6;
  return data.universe
    .flatMap((m) =>
      m.reserves.flatMap((debt) => {
        const t = debt.terms;
        if (!t?.active || debt.util < 0.9 || debt.supplyUsd <= 0) return [];
        const sibling = m.reserves
          .filter(
            (r) =>
              r.mint !== debt.mint &&
              r.terms?.active &&
              r.terms.queue === "0" &&
              r.apy < debt.apy &&
              Math.min(
                r.terms.free,
                r.terms.availableOnChain,
                r.terms.borrowLimit - r.terms.borrowed,
              ) >= size,
          )
          .sort((a, b) => a.apy - b.apy);
        if (!sibling.length) return [];
        const bridge = main.reserves.find(
          (r) =>
            m !== main &&
            r.mint === debt.mint &&
            r.terms?.active &&
            r.terms.queue === "0" &&
            r.terms.flashFeeSf === "0" &&
            Math.min(r.terms.free, r.terms.availableOnChain) >= size,
        );
        const collateral = m.reserves
          .filter((r) => r.maxLtv > 0 && r.mint !== debt.mint)
          .sort((a, b) => b.supplyUsd - a.supplyUsd)[0];
        return [
          {
            market: m.name,
            marketId: m.lendingMarket,
            debt,
            free: t.free,
            queue: t.queue,
            replacements: sibling,
            collateral,
            bridge: bridge?.key ?? null,
          },
        ];
      }),
    )
    .sort((a, b) => a.free - b.free);
}
