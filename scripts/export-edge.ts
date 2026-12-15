import { writeFileSync } from "node:fs";
import { economics, price, veto } from "../src/pricing/recorded";
import { dryLoop, ordinary, run } from "../src/settlement/runner";
import { Q, US } from "../src/settlement/ids";
import { big, reserve, sha256, source, totalSf } from "../src/settlement/vm";

function exportMode(mode: "dry" | "seeded") {
  const { terms, vm, stats } = economics(mode, {
    bountyBps: 30,
    minUSDC: "15950",
    minUsd: "0",
  });
  const us = reserve(vm, US);
  const quote = price(mode);
  const u = BigInt(quote.u);
  return {
    stats,
    terms: {
      opportunityApy: terms.opportunityApy,
      waitHours: terms.waitHours,
      free: String(terms.free),
      collateralUnits: String(terms.collateralUnits),
      residualDebt: String(terms.residualDebt),
      maxLtv: terms.maxLtv,
      maxDebtUsd: String(terms.maxDebtUsd),
      maxNewDebt: String(terms.maxNewDebt),
      protocolLimit: String(terms.protocolLimit),
      oldApy: terms.oldApy,
      newApy: terms.newApy,
      lenderFee: String(terms.lenderFee),
      borrowerFee: String(terms.borrowerFee),
    },
    usReserve: {
      borrowedAmountSf: String(big(us.liquidity.borrowedAmountSf)),
      totalSf: String(totalSf(us)),
      curve: us.config.borrowRateCurve.points.map((p) => ({
        utilizationRateBps: p.utilizationRateBps,
        borrowRateBps: p.borrowRateBps,
      })),
    },
    defaultU: quote.u,
    ordinary: ordinary(mode),
    control: mode === "dry" ? dryLoop(u) : ordinary(mode, 4_000_000_000n),
    flash: run(mode, u, "flash"),
    loop: mode === "dry" ? null : run(mode, u, "loop"),
    rollback: run(mode, u, "rollback"),
    veto: veto(mode),
  };
}

const payload = {
  slot: source.slot,
  snapshotHash: sha256,
  q: String(Q),
  dry: exportMode("dry"),
  seeded: exportMode("seeded"),
};

writeFileSync(
  "fixtures/edge-proof.json",
  JSON.stringify(payload, null, 2) + "\n",
);
console.log("Wrote fixtures/edge-proof.json");
