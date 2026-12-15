import { clear, type Terms } from "../pricing/engine";
import type { Book } from "../pricing/coingecko";
import { scan } from "../scanner/kamino";
import { radar } from "../scanner/radar";
import edge from "../../fixtures/edge-proof.json";
import coingecko from "../../fixtures/coingecko-snapshot.json";
import captured from "../../fixtures/jupiter.json";
import markets from "../../fixtures/kamino-markets-snapshot.json";
import deployment from "../../fixtures/devnet-deployment.json";

type Mode = "dry" | "seeded";
type Intent = { bountyBps: number; minUSDC: string; minUsd: string };
type Role = "lender" | "borrower";
type CurvePoint = { utilizationRateBps: number; borrowRateBps: number };
type EdgeEnv = {
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  SOLANA_DEVNET_RPC_URL?: string;
};

const recorded = coingecko as unknown as Book;
const quotedAt = Math.max(recorded.asOf, captured.captured);
const defaults: Intent = { bountyBps: 30, minUSDC: "15950", minUsd: "0" };
const SF = 1n << 60n;
const RPC_ENDPOINTS = ["https://api.devnet.solana.com"];

function scenario(mode: unknown): Mode {
  if (mode !== "seeded" && mode !== "dry") throw Error("Unknown cash scenario");
  return mode;
}

function intent(body: Record<string, unknown>): Intent {
  return {
    bountyBps:
      body.bountyBps === undefined ? defaults.bountyBps : Number(body.bountyBps),
    minUSDC:
      body.minUSDC === undefined ? defaults.minUSDC : String(body.minUSDC),
    minUsd: body.minUsd === undefined ? defaults.minUsd : String(body.minUsd),
  };
}

function units(s: string) {
  if (typeof s !== "string" || !/^\d{1,7}(\.\d{1,6})?$/.test(s))
    throw Error("Enter a non-negative amount with up to six decimals");
  const [whole, rest = ""] = s.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(rest.padEnd(6, "0"));
}

function usApy(
  res: { borrowedAmountSf: string; totalSf: string; curve: CurvePoint[] },
  borrowChange: bigint,
) {
  const utilization =
    Number(BigInt(res.borrowedAmountSf) + borrowChange * SF) /
    Number(BigInt(res.totalSf));
  const x = Math.min(10000, utilization * 10000);
  const idx = res.curve.findIndex((p, i) => i > 0 && p.utilizationRateBps >= x);
  const l = res.curve[Math.max(0, idx - 1)];
  const h = res.curve[Math.max(1, idx)];
  const apr =
    (l.borrowRateBps +
      ((h.borrowRateBps - l.borrowRateBps) * (x - l.utilizationRateBps)) /
        (h.utilizationRateBps - l.utilizationRateBps)) /
    10000;
  return Math.expm1(apr);
}

function quoteFor(mode: Mode, input: Intent) {
  const data = edge[mode];
  const base = data.terms;
  const terms: Terms = {
    bountyBps: input.bountyBps,
    minUSDC: units(input.minUSDC),
    minUsd: units(input.minUsd),
    opportunityApy: base.opportunityApy,
    waitHours: base.waitHours,
    free: BigInt(base.free),
    collateralUnits: BigInt(base.collateralUnits),
    residualDebt: BigInt(base.residualDebt),
    maxLtv: base.maxLtv,
    maxDebtUsd: BigInt(base.maxDebtUsd),
    maxNewDebt: BigInt(base.maxNewDebt),
    protocolLimit: BigInt(base.protocolLimit),
    oldApy: base.oldApy,
    newApy: base.newApy,
    lenderFee: BigInt(base.lenderFee),
    borrowerFee: BigInt(base.borrowerFee),
  };
  const preliminary = clear(recorded, captured, terms, quotedAt);
  const quote = clear(
    recorded,
    captured,
    { ...terms, newApy: usApy(data.usReserve, BigInt(preliminary.u)) },
    quotedAt,
  );
  return {
    ...quote,
    stats: data.stats,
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

async function sha256Hex(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function encodeToken(obj: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeToken<T>(token: string): T | null {
  try {
    const pad = token.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(pad + "=".repeat((4 - (pad.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

type StoredRequest = {
  id: string;
  mode: Mode;
  input: Intent;
  created: number;
  expires: number;
  method: "flash" | "loop";
  messageHash: string;
  initialHash: string;
  snapshotHash: string;
  slot: number;
  approved: Role[];
  quote: ReturnType<typeof quoteFor>;
  receipt?: Record<string, unknown>;
};

const requests = new Map<string, StoredRequest>();

function receiptFor(
  mode: Mode,
  method: "flash" | "loop",
  quote: ReturnType<typeof quoteFor>,
  reqMeta: { id: string; expires: number; input: Intent },
) {
  const data = edge[mode];
  const base = (method === "loop" ? data.loop : data.flash) as Record<
    string,
    unknown
  > | null;
  if (!base) throw Error("no seed cash");
  const cloned = structuredClone(base) as {
    u: string;
    pre: Record<string, string>;
    post: Record<string, string>;
    delta: Record<string, string>;
    logs: string[];
  };
  if (quote.u !== data.defaultU) {
    const u = BigInt(quote.u);
    cloned.u = quote.u;
    cloned.post.lenderUSDC = String(BigInt(cloned.pre.lenderUSDC) + u);
    cloned.delta.lenderUSDC = String(u);
    cloned.post.debtUSDC = String(BigInt(cloned.pre.debtUSDC) + u);
    cloned.delta.debtUSDC = String(u);
    cloned.post.cashUSDC = String(BigInt(cloned.pre.cashUSDC) - u);
    cloned.delta.cashUSDC = String(-u);
    cloned.post.vaultUS = String(BigInt(cloned.pre.vaultUS) - u);
    cloned.delta.vaultUS = String(-u);
  }
  return {
    ...cloned,
    pricing: quote,
    request: reqMeta,
  };
}

async function hydrateRequest(id: string): Promise<StoredRequest> {
  const existing = requests.get(id);
  if (existing) return existing;
  const meta = decodeToken<{
    m: Mode;
    i: Intent;
    k: "flash" | "loop";
    c: number;
    e: number;
  }>(id);
  if (!meta) throw Error("Unknown request");
  const quote = quoteFor(meta.m, meta.i);
  const base = (
    meta.k === "loop" ? edge[meta.m].loop : edge[meta.m].flash
  ) as { initialHash: string; messageHash: string } | null;
  if (!base) throw Error("no seed cash");
  const messageHash = await sha256Hex(
    JSON.stringify([id, meta.e, meta.m, meta.i, quote.u, base.messageHash]),
  );
  const view: StoredRequest = {
    id,
    mode: meta.m,
    input: meta.i,
    created: meta.c,
    expires: meta.e,
    method: meta.k,
    messageHash,
    initialHash: base.initialHash,
    snapshotHash: edge.snapshotHash,
    slot: edge.slot,
    approved: [],
    quote,
  };
  requests.set(id, view);
  return view;
}

function readU64LE(buf: Uint8Array, offset: number) {
  let out = 0n;
  for (let i = 7; i >= 0; i--) out = (out << 8n) + BigInt(buf[offset + i]);
  return out;
}

function readU128LE(buf: Uint8Array, offset: number) {
  let out = 0n;
  for (let i = 15; i >= 0; i--) out = (out << 8n) + BigInt(buf[offset + i]);
  return out;
}

function decodeBase64(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let cachedDevnet: { at: number; data: Record<string, unknown> } | undefined;

async function devnetStatus(customRpc?: string) {
  if (cachedDevnet && Date.now() - cachedDevnet.at < 10_000)
    return cachedDevnet.data;
  const endpoints = customRpc
    ? [customRpc, ...RPC_ENDPOINTS]
    : RPC_ENDPOINTS;
  let json:
    | {
        result?: {
          context: { slot: number };
          value: Array<{ data: [string, string] } | null>;
        };
        error?: { message?: string };
      }
    | undefined;
  let lastStatus = "unavailable";
  for (const rpcUrl of endpoints) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "solana-client": "js/1.98.4",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getMultipleAccounts",
          params: [
            [deployment.reserves.py, deployment.reserves.flash],
            { encoding: "base64", commitment: "confirmed" },
          ],
        }),
      });
      if (!res.ok) {
        lastStatus = "HTTP " + res.status;
        continue;
      }
      const parsed = (await res.json()) as typeof json;
      if (parsed?.result?.value?.[0] && parsed.result.value[1]) {
        json = parsed;
        break;
      }
      lastStatus = parsed?.error?.message ?? "empty account result";
    } catch (e) {
      lastStatus = e instanceof Error ? e.message : "fetch failed";
    }
  }
  if (!json?.result?.value?.[0] || !json.result.value[1])
    throw Error("Devnet RPC " + lastStatus);
  const py = decodeBase64(json.result.value[0].data[0]);
  const flash = decodeBase64(json.result.value[1].data[0]);
  const pyAvailable = readU64LE(py, 224);
  const pyBorrowedSf = readU128LE(py, 232);
  const pyTotalSf =
    pyAvailable * SF +
    pyBorrowedSf -
    readU128LE(py, 344) -
    readU128LE(py, 360) -
    readU128LE(py, 376);
  const flashAvailable = readU64LE(flash, 224);
  const flashFeeSf = readU64LE(flash, 4904);
  const data = {
    available: String(pyAvailable),
    utilization: pyTotalSf > 0n ? Number(pyBorrowedSf) / Number(pyTotalSf) : 1,
    capacity: String(flashAvailable),
    flashFeeSf: String(flashFeeSf),
    slot: json.result.context.slot,
    lut: deployment.lut,
    faucet: false,
  };
  cachedDevnet = { at: Date.now(), data };
  return data;
}

let liveMarkets: ReturnType<typeof scan> | undefined;
let liveRefreshed = 0;

function getLiveScan() {
  if (!liveMarkets || Date.now() - liveRefreshed > 120_000) {
    liveRefreshed = Date.now();
    liveMarkets = scan().catch((e) => {
      liveMarkets = undefined;
      throw e;
    });
  }
  return liveMarkets;
}

async function handleApi(
  path: string,
  method: string,
  body: Record<string, unknown>,
  env: EdgeEnv,
) {
  if (path === "/api/devnet/status" && method === "GET")
    return devnetStatus(env.SOLANA_DEVNET_RPC_URL);
  if (path.startsWith("/api/devnet/"))
    throw Error(
      "Two-wallet Devnet signing runs locally with pnpm dev (hosted site shows live Devnet telemetry and verified onchain proof)",
    );

  const reqMatch = /^\/api\/requests\/([A-Za-z0-9_-]+)$/.exec(path);
  if (method === "GET") {
    if (reqMatch) return hydrateRequest(reqMatch[1]);
    if (path === "/api/radar")
      return radar(markets, recorded, false, recorded.asOf);
    if (path === "/api/live") {
      const data = await getLiveScan();
      return {
        ...radar(data, recorded, false, recorded.asOf),
        collecting: false,
        loaded: Object.keys(recorded.assets).length,
        missing: [],
      };
    }
  } else if (method === "POST") {
    if (reqMatch) {
      const view = await hydrateRequest(reqMatch[1]);
      const now = Date.now();
      if (now >= view.expires) throw Error("Expired request · reprice");
      const role = body.role;
      if (role !== "lender" && role !== "borrower") throw Error("Invalid role");
      if (view.receipt || view.approved.includes(role))
        throw Error("Already signed");
      if (body.messageHash !== view.messageHash)
        throw Error("Review the exact message");
      if (view.approved.length === 1 || role === "borrower") {
        if (!view.approved.includes("lender") && role === "borrower")
          view.approved.push("lender");
        view.receipt = receiptFor(view.mode, view.method, view.quote, {
          id: view.id,
          expires: view.expires,
          input: view.input,
        });
      }
      if (!view.approved.includes(role)) view.approved.push(role);
      return view;
    }
    if (path === "/api/live") return { collecting: false };
    const mode = scenario(body.mode);
    const input = intent(body);
    if (path === "/api/quote") return quoteFor(mode, input);
    if (path === "/api/requests") {
      const kind = body.method === undefined ? "flash" : body.method;
      if (kind !== "flash" && kind !== "loop") throw Error("Unknown method");
      if (kind === "loop" && !edge[mode].loop) throw Error("no seed cash");
      quoteFor(mode, input);
      const now = Date.now();
      const id = encodeToken({
        m: mode,
        i: input,
        k: kind,
        c: now,
        e: now + 300_000,
      });
      return hydrateRequest(id);
    }
    if (path === "/api/ordinary") return edge[mode].ordinary;
    if (path === "/api/control") return edge[mode].control;
    if (path === "/api/veto") return edge[mode].veto;
    if (path === "/api/rollback") {
      const quote = quoteFor(mode, input);
      return { ...edge[mode].rollback, verdict: quote.verdict };
    }
  }
  throw Error("Unknown endpoint");
}

export default {
  async fetch(request: Request, env: EdgeEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("Not found", { status: 404 });
    }
    try {
      let body: Record<string, unknown> = {};
      if (request.method === "POST") {
        const text = await request.text();
        if (text.length > 4096) throw Error("Oversized body");
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      }
      const data = await handleApi(url.pathname, request.method, body, env);
      return new Response(JSON.stringify(data), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Invalid request";
      const veto =
        /^(No overlap|Stale CoinGecko|Missing CoinGecko|no seed cash|Enter a non-negative|Invalid terms)/.test(
          reason,
        );
      const status = veto ? 200 : reason.startsWith("Unknown") ? 404 : 422;
      return new Response(JSON.stringify({ error: reason.slice(0, 180) }), {
        status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });
    }
  },
};
