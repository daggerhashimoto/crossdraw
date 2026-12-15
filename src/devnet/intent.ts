import deployment from "../../fixtures/devnet-deployment.json";
import { Q } from "../settlement/ids";

export const U = 15_968_856_646n;
export const validFor = 600_000;
export interface Intent {
  id: string;
  lender: string;
  expires: number;
}
export function intentText({ id, lender, expires }: Intent) {
  return [
    "Crossdraw / Solana Devnet / 1-pass flash exit v1",
    "Lender: " + lender,
    "Redeem devPYUSD base units: " + Q,
    "Receive devUSDC base units: " + U,
    "Flash fee: 0",
    "Market: " + deployment.markets.jlp,
    "Bridge: " + deployment.markets.main,
    "devPYUSD: " + deployment.mints.py,
    "devUSDC: " + deployment.mints.us,
    "Request: " + id,
    "Expires: " + new Date(expires).toISOString(),
    "Test tokens only. Settlement requires a separate transaction signature.",
  ].join("\n");
}
