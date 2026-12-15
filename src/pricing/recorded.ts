import { readFileSync } from "node:fs";
import { type Case, provision } from "../settlement/fixture";
import { Q, PY, US, JL } from "../settlement/ids";
import { big, obligation, reserve, SF } from "../settlement/vm";
import { obligationKey } from "../settlement/instructions";
import { rate, state } from "../settlement/state";
import { type Book } from "./coingecko";
import { clear, type Terms, hardFloor } from "./engine";
import captured from "../../fixtures/jupiter.json";
import original from "../../marks.json";

export const recorded: Book = JSON.parse(
  readFileSync("fixtures/coingecko-snapshot.json", "utf8"),
);
export const quotedAt = Math.max(recorded.asOf, captured.captured);
export const defaults = { bountyBps: 30, minUSDC: "15950", minUsd: "0" };
export type Intent = typeof defaults;
export function units(s: string) {
  if (typeof s !== "string" || !/^\d{1,7}(\.\d{1,6})?$/.test(s))
    throw Error("Enter a non-negative amount with up to six decimals");
  const [whole, rest = ""] = s.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(rest.padEnd(6, "0"));
}
export function economics(mode: Case, input: Intent) {
  const vm = provision(mode),
    s = state(vm);
  const py = reserve(vm, PY),
    us = reserve(vm, US),
    jl = reserve(vm, JL);
  const o = obligation(vm, obligationKey);
  const residualDebt = s.debtPYUSD - Q;
  const room =
    big(o.allowedBorrowValueSf) * 100_000_000n -
    residualDebt *
      big(py.liquidity.marketPriceSf) *
      big(py.config.borrowFactorPct);
  const protocolLimit =
    room / (big(us.liquidity.marketPriceSf) * big(us.config.borrowFactorPct));
  const terms: Terms = {
    bountyBps: input.bountyBps,
    minUSDC: units(input.minUSDC),
    minUsd: units(input.minUsd),
    opportunityApy: 0.06,
    waitHours: 72,
    free: s.cashPYUSD,
    collateralUnits: s.collateralJLP,
    residualDebt,
    maxLtv: Math.min(0.7, jl.config.loanToValuePct / 100),
    maxDebtUsd: Q,
    maxNewDebt: Q,
    protocolLimit,
    oldApy: rate(vm, PY, -Q, -Q).apy,
    newApy: rate(vm, US, Q).apy,
    lenderFee: 10_000n,
    borrowerFee: 0n,
  };
  return {
    terms,
    vm,
    stats: {
      utilization: rate(vm, PY).utilization,
      cash: String(s.cashPYUSD),
      collateral: String(s.collateralJLP),
      debt: String(s.debtPYUSD),
      oracleJLP: Number(big(jl.liquidity.marketPriceSf)) / Number(SF),
    },
  };
}
export function price(mode: Case, input: Intent = defaults) {
  const { terms, vm, stats } = economics(mode, input);
  const preliminary = clear(recorded, captured, terms, quotedAt);
  const quote = clear(
    recorded,
    captured,
    { ...terms, newApy: rate(vm, US, BigInt(preliminary.u)).apy },
    quotedAt,
  );
  return {
    ...quote,
    stats,
    quotedAt,
    venueAt: captured.captured,
    venueSlot: captured.solo.contextSlot,
    venueIn: captured.solo.inAmount,
    minimumOut: captured.solo.otherAmountThreshold,
    observations: (["PYUSD", "USDC", "JLP"] as const).map((asset) => {
      const f = recorded.assets[asset]!;
      return {
        asset,
        mint: f.mint,
        usd: f.usd,
        dex: f.dex,
        updated: f.updated,
        depth: f.depth,
        volume: f.volume,
        pool: f.pool,
      };
    }),
  };
}
export function veto(mode: Case) {
  const usd = original.marks.USDC.usd;
  let rejection = "";
  try {
    hardFloor(units("16001"), Q, usd);
  } catch (e) {
    rejection = (e as Error).message;
  }
  if (!rejection) throw Error("Expected original marks rejection");
  try {
    price(mode, { ...defaults, minUsd: "16500" });
  } catch (e) {
    if (!(e instanceof Error) || !e.message.startsWith("No overlap")) throw e;
    return {
      noOverlapPriceRejected: true,
      reason: e.message,
      original: {
        received: original.received,
        amount: "16001",
        usd,
        value: hardFloor(units("16001"), 0n, usd),
        minimum: "16000",
        rejection,
      },
    };
  }
  throw Error("Expected disjoint band");
}
