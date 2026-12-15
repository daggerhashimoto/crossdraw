import { useState } from "react";
import {
  ArrowFlowIcon,
  CheckSealIcon,
  ClearingScaleIcon,
  ExternalDiagonalIcon,
  PlusMinusGlyph,
  ReceiptStampIcon,
  RiskOculusIcon,
  RollbackIcon,
  SluiceGateIcon,
} from "./icons";
import {
  amount,
  fmt,
  pct,
  short,
  when,
  type Quote,
  type Receipt,
} from "./client";
export function Coin({ name, size = 24 }: { name: string; size?: number }) {
  return ["PYUSD", "USDC", "JLP", "USDG", "USDT"].includes(name) ? (
    <img
      width={size}
      height={size}
      className="coin"
      src={"/" + name + ".webp"}
      alt=""
    />
  ) : (
    <span className="coin placeholder">{name[0]}</span>
  );
}
export function Fill({ q }: { q: Quote }) {
  const position = (value: string) =>
    10 + (580 * (+value - +q.floor)) / Math.max(1, +q.solo - +q.floor);
  const midpoint = position(q.u);
  const ceiling = position(q.ceiling);
  return (
    <section className="panel fill">
      <h2>
        <ClearingScaleIcon />
        Clearing band <small>USDC</small>
        <span className="badge ok ml-auto">
          <CheckSealIcon />
          Cleared
        </span>
      </h2>
      <div className="band">
        <div>
          <small>Lender floor</small>
          <strong>{amount(q.floor, 6)}</strong>
        </div>
        <div className="middle">
          <small>Clearing midpoint</small>
          <strong>{amount(q.u, 6)}</strong>
        </div>
        <div>
          <small>Borrower ceiling</small>
          <strong>{amount(q.ceiling, 6)}</strong>
        </div>
        <div className="solo">
          <small>Jupiter solo benchmark</small>
          <strong>{amount(q.solo, 6)}</strong>
        </div>
        <svg
          className="scale"
          viewBox="0 0 600 48"
          preserveAspectRatio="none"
          aria-label="Price scale from lender floor to Jupiter solo benchmark"
          role="img"
        >
          <path d="M10 19H590" stroke="var(--steel)" strokeDasharray="3 3" />
          <path d={`M10 19H${ceiling}`} stroke="var(--gold)" strokeWidth="2" />
          {Array.from({ length: 101 }, (_, i) => (
            <path
              key={i}
              d={`M${10 + i * 5.8} 16v-${i % 10 === 0 ? 10 : i % 5 === 0 ? 7 : 4}`}
              stroke={10 + i * 5.8 <= ceiling ? "var(--gold)" : "var(--steel)"}
              opacity={i % 5 === 0 ? 0.9 : 0.44}
            />
          ))}
          <path
            d={`M10 3v23M${ceiling} 3v23`}
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <path
            d="M590 3v23m-5-5 5 5 5-5"
            stroke="var(--steel)"
            fill="none"
            strokeWidth="2"
          />
          <path
            d={`M${midpoint} 29v7H590v-7`}
            stroke="var(--green)"
            fill="none"
          />
          <path
            d={`M${midpoint} 1v26m-7-8 7-7 7 7-7 7z`}
            fill="var(--gold)"
            stroke="var(--gold)"
          />
        </svg>
      </div>
      <div className="metrics">
        <div>
          <small>Exit discount</small>
          <b>{fmt(q.discount)} bps</b>
        </div>
        <div>
          <small>Borrower saves · day 0</small>
          <b className="green">
            +${amount(q.rebate)} <small>vs. Jupiter</small>
          </b>
        </div>
        <div>
          <small>APY spread</small>
          <b>{fmt(q.spread * 100)} pp</b>
        </div>
      </div>
    </section>
  );
}
function Plot({
  series,
  label,
  color,
  reference,
}: {
  series: [number, number][];
  label: string;
  color: string;
  reference: number;
}) {
  const [hover, setHover] = useState<number>();
  const vals = series.map((p) => p[1]),
    lo = Math.min(...vals, reference),
    hi = Math.max(...vals, reference);
  const y = (n: number) => 119 - (112 * (n - lo)) / (hi - lo || 1);
  const x = (i: number) => (600 * i) / (series.length - 1);
  const line = series
    .map((p, i) => (i ? "L" : "M") + x(i).toFixed(2) + " " + y(p[1]).toFixed(2))
    .join(" ");
  const point = hover === undefined ? null : series[hover];
  return (
    <div
      className="chart"
      role="slider"
      tabIndex={0}
      aria-label={"Hourly history in " + label}
      aria-valuemin={0}
      aria-valuemax={series.length - 1}
      aria-valuenow={hover ?? series.length - 1}
      aria-valuetext={
        when((point ?? series.at(-1)!)[0]) +
        " · " +
        fmt((point ?? series.at(-1)!)[1], 4) +
        " " +
        label
      }
      onFocus={() => setHover(series.length - 1)}
      onBlur={() => setHover(undefined)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          setHover(
            Math.max(
              0,
              Math.min(
                series.length - 1,
                (hover ?? series.length - 1) + (e.key === "ArrowLeft" ? -1 : 1),
              ),
            ),
          );
        }
        if (e.key === "Escape") setHover(undefined);
      }}
      onPointerLeave={() => setHover(undefined)}
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        setHover(
          Math.min(
            series.length - 1,
            Math.max(
              0,
              Math.round(
                ((series.length - 1) * (e.clientX - b.left)) / b.width,
              ),
            ),
          ),
        );
      }}
    >
      <svg preserveAspectRatio="none" viewBox="0 0 600 128">
        <defs>
          <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={color} stopOpacity=".24" />
            <stop offset="1" stopColor={color} stopOpacity=".015" />
          </linearGradient>
        </defs>
        {[7, 63, 119].map((y) => (
          <line
            key={y}
            x1={0}
            y1={y}
            x2={600}
            y2={y}
            stroke="#343c43"
            strokeDasharray="3 4"
          />
        ))}
        <path fill="url(#area)" d={line + " L600 128 L0 128Z"} />
        <line
          x1="0"
          x2="600"
          y1={y(reference)}
          y2={y(reference)}
          stroke="var(--dim)"
          strokeDasharray="6 5"
        />
        <path
          stroke={color}
          fill="none"
          strokeWidth="1.45"
          vectorEffect="non-scaling-stroke"
          d={line}
        />
        {point && (
          <g>
            <line x1={x(hover!)} x2={x(hover!)} y1={0} y2={128} stroke="#ddd" />
            <line
              x1={0}
              x2={600}
              y1={y(point[1])}
              y2={y(point[1])}
              stroke="#ddd"
              strokeDasharray="2 3"
            />
            <circle cx={x(hover!)} cy={y(point[1])} r="3" fill={color} />
          </g>
        )}
      </svg>
      <div className="yaxis">
        {[hi, (hi + lo) / 2, lo].map((v, i) => (
          <span key={i}>{fmt(v)}</span>
        ))}
      </div>
      <div className="xaxis">
        {[0, 0.25, 0.5, 0.75, 1].map((x) => (
          <span key={x}>
            {new Date(
              series[Math.round(x * (series.length - 1))][0] * 1000,
            ).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            })}
          </span>
        ))}
      </div>
      {point && (
        <svg className="tip" aria-hidden="true">
          <svg x={x(hover!) / 6 + "%"} overflow="visible">
            <g
              transform={`translate(${(-x(hover!) / 600) * 160} ${y(point[1]) > 64 ? 4 : 72})`}
            >
              <rect
                width="160"
                height="44"
                fill="var(--bg)"
                stroke={color}
                rx="2"
              />
              <text x="9" y="17" fill="var(--ink)">
                {new Date(point[0] * 1000)
                  .toISOString()
                  .slice(0, 19)
                  .replace("T", " ")}{" "}
                UTC
              </text>
              <text x="9" y="34" fill={color}>
                {fmt(point[1], 5)} {label}
              </text>
            </g>
          </svg>
        </svg>
      )}
    </div>
  );
}
export function Risk({ q }: { q: Quote }) {
  const [pledge, switchChart] = useState(false);
  const r = q.risk;
  const reference = pledge
    ? Math.max(...r.closes.map((p) => p[1])) * (1 - r.dd7)
    : r.p99;
  const values = pledge
    ? [
        ["24h drawdown", pct(r.dd24)],
        ["7d drawdown", pct(r.dd7)],
        ["Realized vol", pct(r.volatility)],
        ["LTV haircut", pct(r.haircut)],
      ]
    : [
        ["P95", fmt(r.p95) + " bp"],
        ["P99", fmt(r.p99) + " bp"],
        ["Max", fmt(r.peak) + " bp"],
        ["Debt stress", r.stressBps + " bp"],
      ];
  return (
    <section className="panel risk">
      <h2>
        <RiskOculusIcon />
        Risk engine{" "}
        <a
          className="source"
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noreferrer"
        >
          CoinGecko <ExternalDiagonalIcon size={13} />
        </a>
        <span className="badge ok ml-auto">
          <CheckSealIcon />
          Clear
        </span>
      </h2>
      <div className="chartnav">
        <div className="seg tiny">
          <button aria-pressed={!pledge} onClick={() => switchChart(false)}>
            Peg divergence
          </button>
          <button aria-pressed={pledge} onClick={() => switchChart(true)}>
            JLP collateral
          </button>
        </div>
        <small>{pledge ? "JLP / USD" : "PYUSD / USDC · bps"} · 1h</small>
      </div>
      <Plot
        key={String(pledge)}
        color={pledge ? "var(--steel)" : "var(--gold)"}
        reference={reference}
        label={pledge ? "USD" : "bps"}
        series={pledge ? r.closes : r.cross.map(({ ts, bps }) => [ts, bps])}
      />
      <small className="reference">
        {pledge
          ? "7d drawdown applied to period high · $" + fmt(reference, 4)
          : "99th percentile · " + fmt(reference, 2) + " bp"}
      </small>
      <div className="metrics">
        {values.map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <details>
        <summary>
          <PlusMinusGlyph />
          CoinGecko marks & DEX pools
        </summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Mint</th>
                <th>USD</th>
                <th>DEX</th>
                <th>Pool TVL</th>
                <th>24h volume</th>
                <th>Updated UTC</th>
              </tr>
            </thead>
            <tbody>
              {q.observations.map((a) => (
                <tr key={a.asset}>
                  <td title={a.mint}>{a.asset}</td>
                  <td>{a.usd}</td>
                  <td>{fmt(a.dex, 5)}</td>
                  <td>${fmt(a.depth, 0)}</td>
                  <td>${fmt(a.volume, 0)}</td>
                  <td>{when(a.updated).slice(11, 16)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Pool TVL and volume come from GeckoTerminal. The collateral limit uses
          the greater of its worst historical drawdown and a one-day volatility
          shock. CoinGecko marks constrain the quote. Scope prices govern KLend.
        </p>
      </details>
    </section>
  );
}
export function Comparison({ q }: { q: Quote }) {
  const loop = Number(q.stats.cash) >= 8e9;
  return (
    <section className="panel comparison">
      <h2>
        <ArrowFlowIcon />
        Route comparison <small className="ml-auto">16,000 PYUSD</small>
      </h2>
      <div className="scroll">
        <table className="stack">
          <thead>
            <tr>
              <th>Route</th>
              <th>Lender receives</th>
              <th>Borrower USDC debt</th>
              <th>Seed required</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Crossdraw · 1-pass flash</td>
              <td>{amount(q.u, 6)} USDC</td>
              <td>{amount(q.u, 6)}</td>
              <td>0 PYUSD</td>
              <td className="green">0% flash fee</td>
            </tr>
            <tr>
              <td>Native debt swap · Jupiter proxy</td>
              <td>—</td>
              <td>{amount(q.venueIn, 6)}</td>
              <td>—</td>
              <td>Solo quote</td>
            </tr>
            <tr>
              <td>2-pass · no flash</td>
              <td>{loop ? amount(q.u, 6) + " USDC" : "—"}</td>
              <td>{loop ? amount(q.u, 6) : "—"}</td>
              <td>8,000 PYUSD</td>
              <td className={loop ? "green" : "amber"}>
                {loop ? "Eligible" : "No seed"}
              </td>
            </tr>
            <tr>
              <td>Ordinary withdrawal</td>
              <td>—</td>
              <td>—</td>
              <td>16,000 PYUSD</td>
              <td className="amber">Illiquid</td>
            </tr>
          </tbody>
        </table>
      </div>
      <details>
        <summary>
          <PlusMinusGlyph />
          How the price clears
        </summary>
        <p>
          A sale after withdrawal would return {amount(q.hypothetical, 6)} USDC.
          Withdrawal is unavailable. The lender reservation of{" "}
          {amount(q.reservation, 6)} includes 72 hours at 6% opportunity APY.
          The higher of that reservation, the requested minimum and the
          CoinGecko USD floor gets a 0.01 USDC network cost buffer.
        </p>
        <p>
          Jupiter exact-in guarantees at least {amount(q.minimumOut, 6)} PYUSD
          at the quoted threshold. Crediting surplus output gives a solo
          benchmark of {amount(q.solo, 6)} USDC. This recorded quote at slot{" "}
          {q.venueSlot} estimates the swap leg. Kamino’s native swap was never
          sent.
        </p>
        <p>
          Stress cap {amount(q.stressCap)} USDC · collateral headroom{" "}
          {amount(q.headroom)} USDC · bounty band {fmt(q.band[0])}–
          {fmt(q.band[1])} bps. Break-even {fmt(q.breakEvenHours)} hours. The
          rebate equals {fmt(q.equivalentHours)} hours of variable interest
          savings. Both routes benefit from the rate switch.
        </p>
      </details>
    </section>
  );
}
export function Result({ r }: { r: Receipt }) {
  const undo = r.forcedLastTransferRollback;
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }),
    );
    a.download = "crossdraw-" + r.messageHash.slice(0, 8) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return (
    <section className="panel result" id="receipt">
      <h2>
        {undo ? <RollbackIcon /> : <CheckSealIcon />}
        {undo ? "Rollback verified" : "Settled in LiteSVM"}
        <button className="secondary ml-auto" onClick={download}>
          <ReceiptStampIcon />
          Receipt
        </button>
      </h2>
      <p>
        {undo ? (
          "The final transfer failed. All economic balances returned to their starting values."
        ) : (
          <>
            The lender received{" "}
            <strong>{amount(r.delta.lenderUSDC, 6)} USDC</strong>. The borrower
            replaced {fmt(-Number(r.delta.debtPYUSD) / 1e6, 0)} PYUSD of debt
            and kept their JLP collateral.
          </>
        )}
      </p>
      <div className="metrics">
        {[
          ["Packet", fmt(r.txBytes, 0) + " / 1,232 B"],
          ["Compute", fmt(r.computeUnits, 0) + " CU"],
          ["Accounts", r.accounts],
          ["Health factor", fmt(r.health.factor, 4)],
        ].map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <p>
        <SluiceGateIcon size={14} /> Slot {r.slot} · snapshot{" "}
        <span title={r.snapshotHash}>{short(r.snapshotHash)}</span> ·{" "}
        {fmt(r.feeLamports, 0)} lamports ·{" "}
        {pct(Math.min(1, r.postRates.PYUSD.utilization))} post-utilization ·
        CoinGecko cleared
      </p>
      <div className="scroll">
        <table className="stack">
          <thead>
            <tr>
              <th>Balance</th>
              <th>Before</th>
              <th>After</th>
              <th>Delta</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["lenderUSDC", "Lender · USDC received"],
              ["cPYUSD", "Lender · cPYUSD claims"],
              ["debtPYUSD", "Borrower · PYUSD debt"],
              ["debtUSDC", "Borrower · USDC debt"],
              ["collateralJLP", "Borrower · JLP collateral"],
              ["cashPYUSD", "JLP Market · PYUSD cash"],
              ["cashMain", "Main Market · PYUSD cash"],
              ["cashUSDC", "JLP Market · USDC cash"],
            ].map(([k, name]) => (
              <tr key={k}>
                <td title={k}>{name}</td>
                <td>{amount(r.pre[k], 6)}</td>
                <td>{amount(r.post[k], 6)}</td>
                <td className={r.delta[k] === "0" ? "" : "green"}>
                  {Number(r.delta[k]) > 0 ? "+" : ""}
                  {amount(r.delta[k], 6)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>
          <PlusMinusGlyph />
          Signed message, logs & full reconciliation
        </summary>
        <pre>{JSON.stringify(r, null, 2)}</pre>
      </details>
    </section>
  );
}
