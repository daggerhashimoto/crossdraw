import { readFileSync, writeFileSync } from "node:fs";
import {
  mints,
  fetchFeed,
  type Book,
  type Asset,
} from "../src/pricing/coingecko";
import { venue } from "../src/pricing/routes";

const file = "fixtures/coingecko-snapshot.json";
const data: Book = process.argv.includes("--resume")
  ? JSON.parse(readFileSync(file, "utf8"))
  : { asOf: 0, assets: {}, errors: {} };
const primary: Asset[] = ["JLP", "PYUSD", "USDC"];
const names = [
  ...new Set([
    ...primary,
    "USDT",
    "USDe",
    "wYLDS",
    "PAXG",
    "STRCx",
    ...Object.keys(mints),
  ] as Asset[]),
];
for (const s of names) {
  if (data.assets[s]) continue;
  console.log("Fetching", s, new Date().toISOString());
  try {
    const f = await fetchFeed(s);
    data.assets[s] = f;
    delete data.errors[s];
    console.log(s, [
      f.usd,
      f.dex,
      f.depth,
      f.volume,
      f.prices.length,
      f.hour.length,
      f.observed - f.updated,
      f.observed - f.traded,
    ]);
  } catch (e) {
    data.errors[s] = (e as Error).message.slice(0, 80);
    console.error(s, data.errors[s]);
  }
  if (s === "USDC") {
    data.asOf = Math.floor(Date.now() / 1000);
    writeFileSync(
      "fixtures/jupiter.json",
      JSON.stringify(await venue(), null, 2) + "\n",
    );
  }
  writeFileSync(file, JSON.stringify(data) + "\n");
}
if (primary.some((s) => !data.assets[s])) throw Error("missing proof assets");
