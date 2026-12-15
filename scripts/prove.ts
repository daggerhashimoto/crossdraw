import assert from "node:assert/strict";
import { ordinary, run, dryLoop } from "../src/settlement/runner";
import { price, veto } from "../src/pricing/recorded";

import { source } from "../src/settlement/vm";

const cases = (["dry", "seeded"] as const).map((mode) => {
  const first = ordinary(mode);
  assert.equal(first.ordinaryRedeemError, "InsufficientLiquidity");
  const quote = price(mode);
  const { cross, closes, ...stress } = quote.risk;
  const u = BigInt(quote.u);
  const flash = run(mode, u, "flash");
  const loop = mode === "dry" ? dryLoop(u) : run(mode, u, "loop");
  const rollback = run(mode, u, "rollback");
  const rejection = veto(mode);
  assert(
    flash.flashExitSuccess &&
      rollback.forcedLastTransferRollback &&
      rejection.noOverlapPriceRejected,
  );
  return {
    mode,
    step1: first,
    step2: {
      pricing: {
        ...quote,
        risk: {
          ...stress,
          synchronizedHours: cross.length,
          collateralBars: closes.length,
        },
      },
      flash,
      loop,
    },
    step3: rollback,
    step4: rejection,
  };
});
console.log(
  JSON.stringify(
    {
      environment:
        "Offline LiteSVM • disposable positions • recorded CoinGecko, GeckoTerminal and Jupiter",
      programs: source.programs,
      smallControl: ordinary("seeded", 4_000_000_000n),
      cases,
    },
    null,
    2,
  ),
);
