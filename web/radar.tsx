import { useEffect, useState } from "react";
import { RadarSweepIcon, RefreshArcIcon, SearchLensIcon } from "./icons";
import { api, fmt, when, pct, type Radar } from "./client";
import { Coin } from "./insights";
export function MarketRadar() {
  const [live, setLive] = useState(false),
    [data, setData] = useState<Radar>(),
    [error, setError] = useState(""),
    [generation, bump] = useState(0);
  const [filter, setFilter] = useState(""),
    [flash, setFlash] = useState(false),
    [assets, showAssets] = useState(false);
  useEffect(() => {
    let active = true,
      timer: number;
    setError("");
    setData(undefined);
    async function read() {
      try {
        const response = await api<Radar>(live ? "live" : "radar");
        if (!active) return;
        setData(response);
        if (live && response.collecting) timer = window.setTimeout(read, 8000);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [live, generation]);
  const rows = data?.rows.filter(
    (r) =>
      (!flash || r.bridge) &&
      [r.market, r.symbol, r.replacement, r.collateral]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Crunch radar</h1>
          <p>
            Kamino reserves above 90% utilization with a cheaper, liquid
            stablecoin in the same market.
          </p>
        </div>
        <div className="seg">
          <button aria-pressed={!live} onClick={() => setLive(false)}>
            Recorded
          </button>
          <button aria-pressed={live} onClick={() => setLive(true)}>
            Live
          </button>
        </div>
      </div>
      <section className="panel radar">
        <h2>
          <RadarSweepIcon />
          {data ? data.count + " markets scanned" : "Scanning markets…"}{" "}
          <span className="source">Kamino + CoinGecko</span>
        </h2>
        {error && <p className="warn">{error}</p>}
        {data && (
          <>
            <p>
              {live ? "Live Kamino" : "Snapshot"} ·{" "}
              {when(Date.parse(data.capturedAt) / 1000)} ·{" "}
              {live
                ? "CoinGecko feeds loaded " +
                  data.loaded +
                  " · " +
                  (data.collecting ? "collecting" : "idle")
                : "Recorded CoinGecko and GeckoTerminal observations"}
            </p>
            <div className="tools">
              <div className="seg">
                <button
                  aria-pressed={!assets}
                  onClick={() => showAssets(false)}
                >
                  Routes
                </button>
                <button aria-pressed={assets} onClick={() => showAssets(true)}>
                  Asset risk
                </button>
              </div>
              {!assets && (
                <>
                  <div className="search">
                    <SearchLensIcon size={16} />
                    <input
                      placeholder="Search market or token"
                      aria-label="Search market or token"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={flash}
                      onChange={(e) => setFlash(e.target.checked)}
                    />{" "}
                    Zero-fee bridge only
                  </label>
                </>
              )}
              {live && (
                <button
                  className="secondary"
                  onClick={async () => {
                    try {
                      await api("live", {});
                      bump((i) => i + 1);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                  disabled={data.collecting}
                >
                  <RefreshArcIcon />
                  Refresh CoinGecko
                </button>
              )}
            </div>
            {assets ? (
              <>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Asset",
                          "CoinGecko",
                          "DEX",
                          "Pool TVL",
                          "24h volume",
                          "24h DD",
                          "7d DD",
                          "Vol / yr",
                          "Collateral check",
                        ].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.observations.map((f) => (
                        <tr key={f.mint}>
                          <td title={f.mint}>{f.symbol}</td>
                          <td title={when(f.observed)}>
                            {f.usd ? "$" + fmt(f.usd, 5) : "—"}
                          </td>
                          <td>${fmt(f.dex, 5)}</td>
                          <td>${fmt(f.depth, 0)}</td>
                          <td>${fmt(f.volume, 0)}</td>
                          <td>{f.history ? pct(f.history.dd24) : "—"}</td>
                          <td>{f.history ? pct(f.history.dd7) : "—"}</td>
                          <td>{f.history ? pct(f.history.volatility) : "—"}</td>
                          <td className={f.reason ? "amber" : "green"}>
                            {f.reason.split(" ·")[0] || "Within limits"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>
                  Per-mint checks at observation time. DD measures
                  peak-to-trough drawdown on closed hourly candles. Pool TVL
                  approximates depth. A route also needs synchronized marks, a
                  cheaper sibling and protocol eligibility.
                </p>
                {!data.observations.length && (
                  <p>
                    Waiting for evidence. Refresh CoinGecko to load live feeds.
                    Missing evidence blocks pricing.
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Market",
                          "Debt → switch",
                          "Utilization",
                          "Free",
                          "APY spread",
                          "0% flash",
                          "Pool TVL",
                          "P99",
                          "7d stress",
                          "Band · bps",
                        ].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows?.map((r) => (
                        <tr key={r.key}>
                          <td title={r.key}>
                            {r.market.replace(" Market", "")}
                          </td>
                          <td>
                            <div className="inline-flex items-center gap-2">
                              <Coin name={r.symbol} size={19} />
                              {r.symbol} → {r.replacement}
                            </div>
                          </td>
                          <td className={r.util > 0.99 ? "amber" : ""}>
                            {pct(Math.min(1, r.util))}
                          </td>
                          <td>{fmt(r.free)}</td>
                          <td>{fmt(100 * (r.apy - r.targetApy))} pp</td>
                          <td
                            title={r.bridge ?? undefined}
                            className={r.bridge ? "green" : ""}
                          >
                            {r.bridge ? "Eligible" : "—"}
                          </td>
                          <td>
                            {r.depth
                              ? "$" +
                                (r.depth >= 1e6
                                  ? fmt(r.depth / 1e6, 2) + "M"
                                  : fmt(r.depth, 0))
                              : "—"}
                          </td>
                          <td>{r.screen ? fmt(r.screen.tail) + " bp" : "—"}</td>
                          <td>
                            {r.screen
                              ? r.collateral + " " + pct(r.screen.drawdown)
                              : "—"}
                          </td>
                          <td
                            title={r.reason}
                            className={r.screen ? "green" : "muted"}
                          >
                            {r.screen
                              ? r.screen.band.join("–")
                              : r.reason.split(" ·")[0]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!rows?.length && <p>No rows match these filters.</p>}
                <p>
                  Screening only · 16k size. Bands compare a 30 bp exit mandate
                  with empirical stress. Exact fills require positions and a
                  solo quote. A bridge must be external, fully funded,
                  queue-free and have zero fee. Missing or stale feeds close the
                  band. Live data never signs a replay.
                </p>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
