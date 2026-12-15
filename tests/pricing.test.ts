import { it, expect, describe } from "vitest";
import marks from "../marks.json";
import venue from "../fixtures/jupiter.json";
import markets from "../fixtures/kamino-markets-snapshot.json";
import { Q, PY, US, FLASH, MAIN } from "../src/settlement/ids";
import {
  clear,
  hardFloor,
  risk,
  usdFloor,
  type Terms,
} from "../src/pricing/engine";
import {
  recorded,
  price,
  defaults,
  economics,
  quotedAt,
  units,
  veto,
} from "../src/pricing/recorded";
import { validateVenue } from "../src/pricing/routes";
import { mints, type Asset } from "../src/pricing/coingecko";
import { routes } from "../src/scanner/kamino";
import { radar } from "../src/scanner/radar";

const { terms } = economics("dry", defaults);
const solve = (update: Partial<Terms> = {}) =>
  clear(recorded, venue, { ...terms, ...update }, quotedAt);
it("reproduces the exact marks.json hard floor rejection", () => {
  const usdc = marks.marks.USDC.usd;
  expect(hardFloor(16_001_000_000n, 0n, usdc)).toBe("15995.015626");
  expect(() => hardFloor(16_001_000_000n, Q, usdc)).toThrow(
    "Below hard USD floor",
  );
  const limit = usdFloor(Q, usdc);
  expect(() => hardFloor(limit - 1n, Q, usdc)).toThrow();
  expect(() => hardFloor(limit, Q, usdc)).not.toThrow();
  expect(veto("dry").noOverlapPriceRejected).toBe(true);
});
it("uses only synchronized hours, nearest-rank quantiles and completed JLP candles", () => {
  const s = risk(recorded, quotedAt);
  expect(s.cross.length).toBe(335);
  expect(s.p95).toBeCloseTo(8.8372, 4);
  expect(s.p99).toBeCloseTo(9.89266, 4);
  expect(s.peak).toBeCloseTo(11.82107, 4);
  expect(s.dd24).toBeCloseTo(0.1213686, 6);
  expect(s.dd7).toBeCloseTo(0.18705347, 6);
  expect(s.volatility).toBeCloseTo(0.61674186, 6);
  expect(s.haircut).toBe(s.dd7);
  expect(s.closes.at(-1)![0] + 3600).toBeLessThanOrEqual(
    recorded.assets.JLP!.observed,
  );
  expect(s.stressBps).toBe(12);
});
it.each([15, 25, 30, 35])(
  "clears a %i bp bounty between both limits",
  (bountyBps) => {
    const q = solve({ bountyBps });
    expect(BigInt(q.u)).toBe((BigInt(q.floor) + BigInt(q.ceiling)) / 2n);
    expect(BigInt(q.u) - terms.lenderFee).toBeGreaterThanOrEqual(terms.minUSDC);
    expect(BigInt(q.solo) - BigInt(q.u)).toBe(BigInt(q.rebate));
    expect(BigInt(q.rebate)).toBeGreaterThan(0n);
    expect(q.saleAvailable).toBe(false);
    expect(BigInt(q.hypothetical)).toBeGreaterThan(BigInt(q.u));
    expect(q.breakEvenHours).toBe(0);
    expect(q.equivalentHours).toBeGreaterThan(0);
    expect(q.band[0]).toBeLessThanOrEqual(q.discount);
    expect(q.band[1]).toBeGreaterThanOrEqual(q.discount);
  },
);
it("applies each lender constraint and fees in base units", () => {
  expect(solve().floor).toBe(
    String(BigInt(solve().reservation) + terms.lenderFee),
  );
  expect(solve({ minUSDC: 15_980_000_000n }).floor).toBe("15980010000");
  const minUsd = 15_975_000_000n;
  expect(solve({ minUsd }).floor).toBe(
    String(usdFloor(minUsd, recorded.assets.USDC!.usd) + terms.lenderFee),
  );
  expect(+solve({ waitHours: 0 }).floor).toBeGreaterThan(+solve().floor);
  expect(+solve({ lenderFee: 0n }).floor).toBeLessThan(+solve().floor);
});
it("enforces the weakest borrower limit including strict solo and fees", () => {
  const bound = 15_960_000_001n;
  expect(solve({ maxNewDebt: bound }).ceiling).toBe(String(bound));
  expect(solve({ protocolLimit: bound, borrowerFee: 1n }).ceiling).toBe(
    String(bound - 1n),
  );
  expect(solve().ceiling).toBe(solve().stressCap);
  expect(() => solve({ collateralUnits: 12_000_000_000n })).toThrow(
    /No overlap/,
  );
  expect(() => solve({ maxDebtUsd: 15_900_000_000n })).toThrow(/No overlap/);
  const v = structuredClone(venue);
  v.solo.inAmount = "15970000000";
  const q = clear(recorded, v, terms, quotedAt);
  expect(BigInt(q.ceiling)).toBe(BigInt(q.solo) - 1n);
});
it("uses actual changed utilization after the cross", () => {
  const dry = price("dry"),
    seeded = price("seeded");
  expect(dry.oldApy).toBeGreaterThan(seeded.oldApy);
  expect(dry.newApy).toBeLessThan(dry.oldApy);
  expect(dry.u).toBe("15968856646");
  expect(dry.rebate).toBe("33731087");
  expect(dry.spread).toBeCloseTo(0.06249, 4);
});
it("accepts a one-unit-wide overlap and rejects the next unit", () => {
  const ceiling = BigInt(solve().ceiling);
  expect(BigInt(solve({ minUSDC: ceiling - terms.lenderFee }).u)).toBe(ceiling);
  expect(() => solve({ minUSDC: ceiling + 1n - terms.lenderFee })).toThrow(
    /No overlap/,
  );
  expect(() => solve({ free: Q })).toThrow(/Ordinary/);
  expect(() => solve({ newApy: terms.oldApy })).toThrow(/cheaper/);
  expect(() => solve({ bountyBps: NaN })).toThrow(/Invalid/);
  expect(() => solve({ maxLtv: 1 })).toThrow(/Invalid/);
});
it.each(["", "-1", "1e3", "0.0000001", "NaN", "1,000"])(
  "rejects ambiguous amount %s",
  (value) => expect(() => units(value)).toThrow(),
);
it("rejects insufficient output, reversed and expired solo routes", () => {
  expect(() => validateVenue(venue, quotedAt + 121)).toThrow(/Expired/);
  expect(() =>
    validateVenue(
      {
        ...venue,
        solo: { ...venue.solo, otherAmountThreshold: String(Q - 1n) },
      },
      quotedAt,
    ),
  ).toThrow(/Insufficient/);
  expect(() => validateVenue({ ...venue, solo: venue.sale }, quotedAt)).toThrow(
    /Invalid/,
  );
  expect(() =>
    validateVenue(
      { ...venue, solo: { ...venue.solo, routePlan: [] } },
      quotedAt,
    ),
  ).toThrow(/Invalid/);
});
describe("CoinGecko vetoes", () => {
  it.each(["PYUSD", "USDC", "JLP"] as const)(
    "fails closed on missing or stale %s",
    (asset) => {
      const book = structuredClone(recorded),
        f = book.assets[asset]!;
      f.updated = quotedAt - 601;
      expect(() => risk(book, quotedAt)).toThrow(/Stale/);
      f.updated = f.observed;
      f.traded = quotedAt - 601;
      expect(() => risk(book, quotedAt)).toThrow(/Stale/);
      delete book.assets[asset];
      expect(() => risk(book, quotedAt)).toThrow(/Missing/);
    },
  );
  it("rejects wrong contracts, DEX divergence and illiquidity", () => {
    const b = structuredClone(recorded),
      f = b.assets.USDC!;
    f.mint = mints.PYUSD;
    expect(() => risk(b, quotedAt)).toThrow(/Missing/);
    f.mint = mints.USDC;
    f.dex = 0.9;
    expect(() => risk(b, quotedAt)).toThrow(/divergence/);
    f.dex = f.usd;
    f.volume = 1;
    expect(() => risk(b, quotedAt)).toThrow(/Thin/);
    f.volume = 60000;
    expect(risk(b, quotedAt).stressBps).toBeGreaterThan(solve().risk.stressBps);
  });
  it("vetoes sparse, mismatched and depegged history", () => {
    const b = structuredClone(recorded),
      f = b.assets.PYUSD!;
    f.prices[10][1] = 0.85;
    expect(() => risk(b, quotedAt)).toThrow(/Tail peg/);
    f.prices = f.prices.slice(-110);
    expect(() => risk(b, quotedAt)).toThrow(/hourly/);
  });
  it("vetoes collateral collapse, missing candles, and stale books", () => {
    const b = structuredClone(recorded),
      f = b.assets.JLP!;
    f.hour[5][3] = f.hour[5][4] = 1;
    expect(() => risk(b, quotedAt)).toThrow(/stress/);
    f.hour = [];
    expect(() => risk(b, quotedAt)).toThrow(/OHLCV/);
    expect(() => clear(b, venue, terms, quotedAt + 1000)).toThrow(/Stale book/);
  });
});
it("screens all markets and verifies capacity, sibling, mint and fee", () => {
  const list = routes(markets),
    candidate = list.find((r) => r.debt.key === PY)!;
  expect(markets.universe).toHaveLength(52);
  expect(candidate.bridge).toBe(FLASH);
  expect(candidate.replacements.some((r) => r.key === US)).toBe(true);
  for (const r of list) {
    expect(r.debt.util).toBeGreaterThanOrEqual(0.9);
    expect(
      r.replacements.every((x) => x.apy < r.debt.apy && x.terms!.free >= 16000),
    ).toBe(true);
    if (r.marketId === MAIN || r.debt.symbol === "USDC")
      expect(r.bridge).toBeNull();
  }
  const copy = structuredClone(markets);
  copy.universe
    .flatMap((g) => g.reserves)
    .find((r) => r.key === FLASH)!.terms!.flashFeeSf = "1";
  expect(routes(copy).find((r) => r.debt.key === PY)?.bridge).toBeNull();
  expect(
    radar(markets, recorded, false, recorded.asOf).rows.find(
      (r) => r.key === PY,
    )?.screen?.tail,
  ).toBeCloseTo(9.89266);
});
it("retains independent exact-mint observations and flags actual long-tail vetoes", () => {
  const panel = radar(markets, recorded, false, recorded.asOf);
  const reserveMints = new Set(
    markets.universe.flatMap((m) => m.reserves.map((r) => r.mint)),
  );
  for (const asset of [
    "PYUSD",
    "USDG",
    "USDe",
    "wYLDS",
    "JLP",
    "PAXG",
    "STRCx",
    "USDC",
    "USDT",
    "CASH",
    "USDS",
  ] as Asset[]) {
    const observation = recorded.assets[asset]!;
    expect(observation.mint).toBe(mints[asset]);
    expect(reserveMints.has(observation.mint)).toBe(true);
    expect(
      observation.sources.some((s) =>
        s.includes(
          "/simple/token_price/solana?contract_addresses=" + mints[asset],
        ),
      ),
    ).toBe(true);
    expect(observation.hour.length).toBeGreaterThan(0);
    expect(observation.depth).toBeGreaterThan(0);
  }
  expect(
    panel.observations.find((a) => a.symbol === "wYLDS")?.reason,
  ).toContain("Stale");
  expect(
    panel.observations.find((a) => a.symbol === "STRCx")?.reason,
  ).toContain("divergence");
  expect(
    panel.observations.find((a) => a.symbol === "PAXG")?.history?.dd7,
  ).toBeGreaterThan(0);
});
