import { writeFileSync } from "node:fs";
import { venue } from "../src/pricing/routes";
const v = await venue();
console.log(
  v.captured,
  v.solo.inAmount,
  v.solo.otherAmountThreshold,
  v.sale.otherAmountThreshold,
);
writeFileSync("fixtures/jupiter.json", JSON.stringify(v, null, 2) + "\n");
