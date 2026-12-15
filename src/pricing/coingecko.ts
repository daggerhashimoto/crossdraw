// Exact contract allowlist taken from Kamino reserves/metrics. PAXG is
// labelled "PAX Gold" by Kamino. No ticker-based price lookup.
export const mints = {
  SOL: "So11111111111111111111111111111111111111112",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  CASH: "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH",
  USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  JLP: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  USDe: "DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT",
  syrupUSDC: "AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj",
  ONyc: "5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5",
  wYLDS: "8fr7WGTVFszfyNWRMXj6fRjZZAnDwmXwEpCrtzmUkdih",
  PRIME: "3b8X44fLF9ooXaUm3hhSgjpmVs6rZZ3pPoGnGahc3Uu7",
  STRCx: "Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH",
  AUTO: "GNE6oDS6jHrfaV3GQVVCCp37fDnT7PiPuewMKBj2bqNm",
  PAXG: "5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW",
};
export type Asset = keyof typeof mints;
type Pair = [number, number];
type Candle = [number, number, number, number, number, number];
type Pool = {
  attributes: {
    address: string;
    reserve_in_usd: string;
    volume_usd: { h24: string };
    base_token_price_usd: string;
    quote_token_price_usd: string;
  };
  relationships: {
    base_token: { data: { id: string } };
    quote_token: { data: { id: string } };
  };
};
export type Feed = {
  mint: string;
  usd: number;
  updated: number;
  dex: number;
  traded: number;
  pool: string;
  depth: number;
  volume: number;
  prices: Pair[];
  hour: Candle[];
  day: Candle[];
  sources: string[];
  observed: number;
};
export type Book = {
  asOf: number;
  assets: Partial<Record<Asset, Feed>>;
  errors: Partial<Record<Asset, string>>;
};
const second = () => Math.floor(Date.now() / 1000);
export const delay = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
async function json<T>(
  url: string,
  headers: Record<string, string>,
  reader: boolean,
) {
  const response = await fetch(reader ? "https://r.jina.ai/" + url : url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const text = await response.text();
  const result = JSON.parse(
    reader ? text.split("Markdown Content:\n")[1] : text,
  );
  if (result?.status?.error_code || result?.error_code)
    throw Error("CoinGecko " + (result.error_code ?? result.status.error_code));
  return result as T;
}
export async function fetchFeed(symbol: Asset): Promise<Feed> {
  const mint = mints[symbol];
  const key = process.env.COINGECKO_API_KEY;
  const pro =
    !!key &&
    ["pro", "analyst"].includes(
      process.env.COINGECKO_API_TIER?.toLowerCase() ?? "",
    );
  const base = "https://" + (pro ? "pro-api" : "api") + ".coingecko.com/api/v3";
  const gt = "https://api.geckoterminal.com/api/v2";
  const sources: string[] = [];
  async function read<T>(path: string, terminal = false): Promise<T> {
    const url = terminal ? gt + path : base + path;
    const headers: Record<string, string> = {};
    if (key && !terminal)
      headers[pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = key;
    // Optional public JSON reader for environments without direct CG TLS.
    // Only allowlisted, keyless GETs. Never forward credentials or user input.
    const reader = !key && !terminal && process.env.CG_PUBLIC_READER === "1";
    if (reader) headers["X-No-Cache"] = "true";
    if (terminal) await delay(13000);
    let result: T;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await json<T>(url, headers, reader);
        break;
      } catch (err) {
        if (!String(err).includes("429") || attempt === 3) throw err;
        await delay(15500);
      }
    }
    sources.push((reader ? "https://r.jina.ai/" : "") + url);
    return result;
  }
  function onchain<T>(path: string) {
    return read<T>(key ? "/onchain" + path : path, !key);
  }
  const token = "/networks/solana/tokens/" + mint;
  const pools = (await onchain<{ data: Pool[] }>(token + "/pools")).data;
  const pool = pools
    .sort(
      (a, b) =>
        Math.min(+b.attributes.reserve_in_usd, +b.attributes.volume_usd.h24) -
        Math.min(+a.attributes.reserve_in_usd, +a.attributes.volume_usd.h24),
    )
    .find(
      (p) =>
        [
          p.relationships.base_token.data.id,
          p.relationships.quote_token.data.id,
        ].includes("solana_" + mint) && +p.attributes.reserve_in_usd > 0,
    );
  if (!pool) throw Error("missing pool");
  const p = pool.attributes;
  const side =
    pool.relationships.base_token.data.id === "solana_" + mint
      ? "base"
      : "quote";
  const poolPath = "/networks/solana/pools/" + p.address;
  async function candles(interval: string, limit: number) {
    const path = "/ohlcv/" + interval + "?currency=usd&limit=" + limit;
    type Chart = { data: { attributes: { ohlcv_list: Candle[] } } };
    const data = key
      ? await onchain<Chart>(token + path)
      : await onchain<Chart>(poolPath + path + "&token=" + side);
    return data.data.attributes.ohlcv_list;
  }
  const hour = await candles("hour", 360);
  const day = await candles("day", 31);
  const chart = await read<{ prices: Pair[] }>(
    "/coins/solana/contract/" + mint + "/market_chart?vs_currency=usd&days=14",
  ).catch(() => null);
  const prices: Pair[] =
    chart?.prices?.map(([time, v]) => [Math.floor(time / 1000), v]) ?? [];
  const pricesPath =
    "/simple/networks/solana/token_price/" +
    mint +
    "?include_last_trade_timestamp=true";
  const marks = (
    await onchain<{
      data: {
        attributes: {
          token_prices: Record<string, string>;
          last_trade_timestamp?: Record<string, number>;
        };
      };
    }>(pricesPath)
  ).data.attributes;
  let traded = marks.last_trade_timestamp?.[mint];
  if (!traded) {
    type Trade = {
      attributes: {
        block_timestamp: string;
        from_token_address: string;
        to_token_address: string;
      };
    };
    const trades = await onchain<{ data: Trade[] }>(poolPath + "/trades");
    traded = Math.max(
      0,
      ...trades.data
        .filter(
          ({ attributes: t }) =>
            t.from_token_address === mint || t.to_token_address === mint,
        )
        .map(({ attributes: t }) => Date.parse(t.block_timestamp) / 1000),
    );
  }
  const spot = await read<
    Record<string, { usd: number; last_updated_at: number }>
  >(
    "/simple/token_price/solana?contract_addresses=" +
      mint +
      "&vs_currencies=usd&include_last_updated_at=true",
  );
  const mark = spot[mint];
  return {
    mint,
    usd: mark?.usd ?? 0,
    updated: mark?.last_updated_at ?? 0,
    dex: Number(marks.token_prices[mint] ?? 0),
    traded,
    pool: p.address,
    depth: +p.reserve_in_usd,
    volume: +p.volume_usd.h24,
    prices,
    hour,
    day,
    sources,
    observed: second(),
  };
}
export async function collect(
  symbols: Asset[],
  progress?: (s: Asset, book: Book) => void,
) {
  const book: Book = { asOf: 0, assets: {}, errors: {} };
  for (const s of symbols) {
    try {
      book.assets[s] = await fetchFeed(s);
    } catch (e) {
      book.errors[s] = (e as Error).message.slice(0, 80);
    }
    book.asOf = second();
    progress?.(s, book);
  }
  return book;
}
