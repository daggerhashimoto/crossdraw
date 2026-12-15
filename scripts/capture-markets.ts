import { writeFileSync } from "node:fs";
import { scan, routes } from "../src/scanner/kamino";
const data = await scan();
console.log(data.universe.length);
console.table(
  routes(data).map((r) => [
    r.market,
    r.debt.symbol,
    r.free,
    r.debt.util,
    r.replacements.map((x) => x.symbol).join(","),
    r.collateral?.symbol,
    !!r.bridge,
  ]),
);
writeFileSync(
  "fixtures/kamino-markets-snapshot.json",
  JSON.stringify(data, null, 2) + "\n",
);
