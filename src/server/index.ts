import { createServer } from "node:http";
import { createServer as viteServer } from "vite";
import { scan } from "../scanner/kamino";
import { radar } from "../scanner/radar";
import { recorded, price, veto } from "../pricing/recorded";
import { collect, type Book } from "../pricing/coingecko";
import { Requests, scenario, intent } from "./requests";
import { ordinary, run, dryLoop } from "../settlement/runner";
import { devnetApi } from "./devnet";

import markets from "../../fixtures/kamino-markets-snapshot.json";

const store = new Requests();
const port = Number(process.env.PORT ?? 5173);
const host = "127.0.0.1";
let liveMarkets: ReturnType<typeof scan> | undefined;
let refreshed = 0;
function liveScan() {
  if (!liveMarkets || Date.now() - refreshed > 120000) {
    refreshed = Date.now();
    liveMarkets = scan().catch((e) => {
      liveMarkets = undefined;
      throw e;
    });
  }
  return liveMarkets;
}
// Live data never replaces the pinned replay. Allow incremental refresh
// so a public rate limit cannot freeze the workbench.
let liveBook: Book = { asOf: 0, assets: {}, errors: {} };
let collecting = false,
  lastStart = 0;
function refresh() {
  if (collecting || Date.now() - lastStart < 300000) return;
  collecting = true;
  lastStart = Date.now();
  collect(
    [
      "PYUSD",
      "USDC",
      "JLP",
      "USDG",
      "USDT",
      "USDS",
      "CASH",
      "syrupUSDC",
      "SOL",
      "PRIME",
      "USDe",
      "wYLDS",
      "STRCx",
      "PAXG",
      "ONyc",
      "AUTO",
    ],
    (_, book) => {
      liveBook = book;
    },
  ).finally(() => {
    collecting = false;
  });
}
async function api(
  path: string,
  method: string,
  body: Record<string, unknown>,
) {
  if (path.startsWith("/api/devnet/"))
    return devnetApi(path.slice("/api/devnet/".length), method, body);
  const match = path.match(/^\/api\/requests\/([0-9a-f-]+)$/);
  if (method === "GET") {
    if (match) return store.get(match[1]);
    if (path === "/api/radar")
      return radar(markets, recorded, false, recorded.asOf);
    if (path === "/api/live") {
      const data = await liveScan();
      return {
        ...radar(data, liveBook, true, Math.floor(Date.now() / 1000)),
        collecting,
        loaded: Object.keys(liveBook.assets).length,
        missing: Object.keys(liveBook.errors),
      };
    }
  } else if (method === "POST") {
    if (match) return store.sign(match[1], body.role, body.messageHash);
    if (path === "/api/live") {
      refresh();
      return { collecting };
    }
    const mode = scenario(body.mode);
    const input = intent(body);
    if (path === "/api/quote") return price(mode, input);
    if (path === "/api/requests") return store.create(mode, input, body.method);
    if (path === "/api/ordinary") return ordinary(mode);
    if (path === "/api/control")
      return mode === "dry"
        ? dryLoop(BigInt(price(mode, input).u))
        : ordinary(mode, 4_000_000_000n);
    if (path === "/api/veto") return veto(mode);
    if (path === "/api/rollback") {
      const quote = price(mode, input);
      return {
        ...run(mode, BigInt(quote.u), "rollback"),
        verdict: quote.verdict,
      };
    }
  }
  throw Error("Unknown endpoint");
}
const server = createServer(async (req, res) => {
  if (
    !["localhost:" + port, host + ":" + port].includes(
      req.headers.host ?? "",
    ) ||
    (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  const path = req.url ?? "/";
  if (!path.startsWith("/api/")) return vite.middlewares(req, res);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    let raw = "";
    if (req.method === "POST") {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw Error("Expected JSON");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) throw Error("Oversized body");
      }
    }
    const result = await api(path, req.method!, JSON.parse(raw || "{}"));
    res.end(JSON.stringify(result));
  } catch (e) {
    const reason = e instanceof Error ? e.message : "Invalid request";
    const veto =
      /^(No overlap|Stale CoinGecko|Missing CoinGecko|no seed cash|Enter a non-negative|Invalid terms)/.test(
        reason,
      );
    res.statusCode = veto ? 200 : reason.startsWith("Unknown") ? 404 : 422;
    res.end(JSON.stringify({ error: reason.slice(0, 180) }));
  }
});
const vite = await viteServer({
  server: { middlewareMode: true, hmr: { server } },
});
server.listen(port, host, () =>
  console.log("Crossdraw  http://" + host + ":" + port),
);
