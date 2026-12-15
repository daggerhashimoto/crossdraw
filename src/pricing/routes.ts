import { PYUSD, USDC, Q } from "../settlement/ids";
export type Quote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  routePlan: unknown[];
  contextSlot: number;
};
export type Venue = {
  captured: number;
  endpoint: string;
  sale: Quote;
  solo: Quote;
};
const endpoint = "https://api.jup.ag/swap/v1/quote";
export async function venue(): Promise<Venue> {
  async function exact(inputMint: string, outputMint: string, amount: bigint) {
    const r = await fetch(
      endpoint +
        "?" +
        new URLSearchParams({
          inputMint,
          outputMint,
          amount: String(amount),
          swapMode: "ExactIn",
          slippageBps: "0",
        }),
      { signal: AbortSignal.timeout(12000) },
    );
    if (!r.ok) throw Error("Jupiter " + r.status);
    return (await r.json()) as Quote;
  }
  // Each candidate must be independently quoted. Only the final verified
  // input can bind. A deficit observation is never accepted as a price.
  let solo = await exact(USDC, PYUSD, Q);
  for (let n = 0; n < 4 && BigInt(solo.otherAmountThreshold) < Q; n++) {
    solo = await exact(
      USDC,
      PYUSD,
      BigInt(solo.inAmount) + (Q - BigInt(solo.otherAmountThreshold)) + 1_000n,
    );
  }
  const sale = await exact(PYUSD, USDC, Q);
  const v = { endpoint, captured: Math.floor(Date.now() / 1000), sale, solo };
  validateVenue(v, v.captured);
  return v;
}
export function validateVenue(v: Venue, now: number) {
  if (
    !Number.isSafeInteger(v.captured) ||
    now - v.captured > 120 ||
    now < v.captured
  )
    throw Error("Expired venue quote");
  for (const [quote, from, to] of [
    [v.solo, USDC, PYUSD],
    [v.sale, PYUSD, USDC],
  ] as const) {
    if (
      quote.inputMint !== from ||
      quote.outputMint !== to ||
      quote.swapMode !== "ExactIn" ||
      !quote.routePlan?.length ||
      ![quote.inAmount, quote.outAmount, quote.otherAmountThreshold].every(
        (n) => /^[1-9]\d*$/.test(n),
      ) ||
      BigInt(quote.otherAmountThreshold) > BigInt(quote.outAmount)
    )
      throw Error("Invalid venue quote");
  }
  if (BigInt(v.sale.inAmount) !== Q || BigInt(v.solo.otherAmountThreshold) < Q)
    throw Error("Insufficient verified solo output");
}
