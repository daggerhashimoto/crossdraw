import { useEffect, useRef, useState } from "react";
import {
  ArrowFlowIcon,
  BorrowerSealIcon,
  BridgeArcIcon,
  CheckSealIcon,
  ChevronGlyphIcon,
  CopyGlyphIcon,
  CrossdrawMark,
  EscapementIcon,
  ExternalDiagonalIcon,
  LenderSealIcon,
  RadarSweepIcon,
  ReceiptStampIcon,
  RefreshArcIcon,
  SluiceGateIcon,
  VetoMarkIcon,
} from "./icons";
import { Overview } from "./Overview";
import { VaultClosing } from "./VaultClosing";
import {
  amount,
  api,
  fmt,
  pct,
  short,
  when,
  type Quote,
  type RequestView,
  type Receipt,
  type Mode,
} from "./client";
import { Coin, Fill, Comparison, Risk, Result } from "./insights";
import { MarketRadar } from "./radar";
import { Environment } from "./Environment";

type Role = "lender" | "borrower";
type Input = RequestView["input"];
const defaults: Input = { bountyBps: 30, minUSDC: "15950", minUsd: "0" };
const idFromUrl = new URLSearchParams(location.search).get("request");
export function App() {
  const [page, go] = useState<"Desk" | "Radar" | "Lab">("Desk");
  const [checked, check] = useState(false);
  const [role, setRole] = useState<Role>(idFromUrl ? "borrower" : "lender");
  const [mode, setMode] = useState<Mode>("dry"),
    [input, set] = useState(defaults);
  const [id, select] = useState(idFromUrl),
    [request, put] = useState<RequestView>();
  const [preview, show] = useState<Quote>(),
    [reason, veto] = useState(""),
    [error, fail] = useState("");
  const [loading, busy] = useState(false),
    [copied, copy] = useState(false),
    [now, tick] = useState(Date.now());
  const [proof, log] = useState<{
    label: string;
    message: string;
    receipt?: Receipt;
  }>();
  const number = useRef(0);
  const q = request?.quote ?? preview;
  const settled = request?.receipt;
  const signed = request?.approved.includes("lender");
  const step = settled
    ? 4
    : signed || role === "borrower"
      ? 3
      : request || checked
        ? 2
        : 1;
  const completed = [
    checked || !!request,
    signed,
    request?.approved.includes("borrower"),
    !!settled,
  ];
  useEffect(() => {
    if (location.hash === "#workbench")
      document
        .getElementById("workbench")
        ?.scrollIntoView({ behavior: "instant" });
  }, []);
  useEffect(() => {
    if (page === "Desk" && id)
      document
        .getElementById(settled ? "receipt" : "order")
        ?.scrollIntoView({ behavior: "instant" });
  }, [id, page, !!settled]);
  useEffect(() => {
    if (proof)
      document
        .querySelector(".lab [aria-live]")
        ?.scrollIntoView({ block: "nearest" });
  }, [proof]);
  function navigate(next: typeof page) {
    go(next);
    fail("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const expired = request && now >= request.expires && !request.receipt;
  const current = (view: RequestView) => {
    put((old) =>
      old?.id === view.id && old.approved.length > view.approved.length
        ? old
        : view,
    );
    setMode(view.mode);
    set(view.input);
  };
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!id || request?.receipt) return;
    let live = true;
    const poll = () =>
      api<RequestView>("requests/" + encodeURIComponent(id))
        .then((v) => {
          if (live) current(v);
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, request?.receipt]);
  useEffect(() => {
    if (id) return;
    const ticket = ++number.current;
    show(undefined);
    veto("");
    const timer = setTimeout(
      () =>
        api<Quote>("quote", { mode, ...input })
          .then((data) => {
            if (number.current === ticket) show(data);
          })
          .catch((e) => {
            if (number.current === ticket) veto(e.message);
          }),
      160,
    );
    return () => {
      clearTimeout(timer);
      number.current++;
    };
  }, [input, mode, id]);
  async function perform(fn: () => Promise<void>) {
    busy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      busy(false);
    }
  }
  function reset(m: Mode = mode) {
    select(null);
    put(undefined);
    setMode(m);
    set({ ...defaults });
    check(false);
    log(undefined);
    fail("");
    copy(false);
    show(undefined);
    setRole("lender");
    history.replaceState(null, "", location.pathname);
  }
  function create(method = "flash") {
    return perform(async () => {
      const view = await api<RequestView>("requests", {
        mode,
        ...input,
        method,
      });
      current(view);
      tick(Date.now());
      select(view.id);
      setRole("lender");
      history.replaceState(null, "", "?request=" + view.id);
      go("Desk");
      log(undefined);
    });
  }
  function sign() {
    if (!request) return;
    perform(async () => {
      const view = await api<RequestView>("requests/" + request.id, {
        role,
        messageHash: request.messageHash,
      });
      current(view);
    });
  }
  function experiment(kind: string) {
    perform(async () => {
      if (kind === "rollback") {
        const r = await api<Receipt>(kind, { mode, ...input });
        log({
          label: "Final transfer failed",
          message:
            "Both repayments executed before the final transfer failed. All economic accounts match their starting hashes.",
          receipt: r,
        });
      } else if (kind === "veto") {
        const v = await api<{ reason: string; original: { value: string } }>(
          kind,
          { mode },
        );
        log({
          label: "Rejected before signing",
          message:
            "16,001 USDC × $0.999626 = $" +
            v.original.value +
            " < $16,000. " +
            v.reason +
            " base units with a $16,500 minimum.",
        });
      } else {
        const r = await api<{
          log?: string;
          amount: string;
          code?: number;
          method?: string;
        }>(kind, { mode });
        log({
          label: r.code
            ? "InsufficientLiquidity · " + r.code
            : "Control redeemed",
          message: r.log
            ? (r.method === "loop" ? "Zero-seed loop" : "Ordinary withdrawal") +
              " failed. " +
              r.log
            : amount(r.amount) + " PYUSD returned to the lender.",
        });
      }
    });
  }
  const scenario = (
    <div className="seg" role="group" aria-label="Free PYUSD">
      <button
        disabled={loading || !!id}
        aria-pressed={mode === "dry"}
        onClick={() => {
          reset("dry");
          check(true);
        }}
      >
        $0 free
      </button>
      <button
        disabled={loading || !!id}
        aria-pressed={mode === "seeded"}
        onClick={() => {
          reset("seeded");
          check(true);
        }}
      >
        $9,917 free
      </button>
    </div>
  );
  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={() => navigate("Desk")}>
            <CrossdrawMark size={32} />
            Crossdraw
          </button>
          <nav>
            {(
              [
                ["Desk", "Overview & Workbench", BridgeArcIcon],
                ["Radar", "52-Market Radar", RadarSweepIcon],
                ["Lab", "Proof Lab", EscapementIcon],
              ] as const
            ).map(([p, name, Icon]) => (
              <button
                key={p}
                aria-current={page === p ? "page" : undefined}
                onClick={() => {
                  if (p === "Desk" && page === p && window.scrollY < 100)
                    document.getElementById("workbench")?.scrollIntoView();
                  else navigate(p);
                }}
              >
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <Environment devnet={false} />
        </div>
      </header>
      <main>
        {page === "Desk" && <Overview />}
        <div className="wrap" id={page === "Desk" ? "workbench" : undefined}>
          {error && (
            <div className="warn" role="alert">
              {error} <button onClick={() => reset()}>Reset</button>
            </div>
          )}
          {page === "Radar" ? (
            <MarketRadar />
          ) : page === "Lab" ? (
            <>
              <div className="pagehead">
                <div>
                  <h1>Proof Lab</h1>
                  <p>
                    Replay signed v0 transactions from a fresh fork of the
                    recorded state.
                  </p>
                </div>
                {scenario}
              </div>
              {id && (
                <button className="secondary mb-4" onClick={() => reset()}>
                  New scenario
                </button>
              )}
              <div className="lab">
                <section className="panel">
                  <h2>
                    <EscapementIcon />
                    Settlement controls
                  </h2>
                  {[
                    ["ordinary", "Ordinary 16k redemption"],
                    ["flash", "1-pass flash exit"],
                    ["rollback", "Force last transfer failure"],
                    ["veto", "Reject a hard USD floor"],
                    [
                      "control",
                      mode === "dry"
                        ? "Run zero-seed loop"
                        : "Redeem 4k control",
                    ],
                    ["loop", "2-pass no-flash exit"],
                  ].map(([kind, name], i) => (
                    <button
                      key={kind}
                      disabled={
                        loading ||
                        (!!id &&
                          (kind === "loop" || kind === "flash") &&
                          request?.method !== kind)
                      }
                      onClick={() =>
                        kind === "flash" || kind === "loop"
                          ? id
                            ? go("Desk")
                            : create(kind)
                          : experiment(kind)
                      }
                    >
                      <span>0{i + 1}</span>
                      {name}
                      <ChevronGlyphIcon />
                    </button>
                  ))}
                </section>
                <section className="panel" aria-live="polite">
                  <h2>
                    <ReceiptStampIcon />
                    Execution log
                  </h2>
                  {proof ? (
                    <>
                      <h3>{proof.label}</h3>
                      <p>{proof.message}</p>
                    </>
                  ) : (
                    <p>
                      Choose a control to see its result here. Settlement opens
                      the shared request for both approvals.
                    </p>
                  )}
                  <p>
                    Recorded mainnet programs · disposable wallets · no funds at
                    risk
                  </p>
                </section>
              </div>
              {proof?.receipt && <Result r={proof.receipt} />}
            </>
          ) : (
            <>
              <div className="pagehead">
                <div>
                  <h2 className="display">Exit workbench</h2>
                  <p>
                    Local replay · Play both roles without a wallet or share a
                    link. Both sides sign or nothing moves.
                  </p>
                </div>
                <div className="seg roles">
                  <button
                    aria-pressed={role === "lender"}
                    onClick={() => {
                      setRole("lender");
                      check(true);
                    }}
                  >
                    <LenderSealIcon />
                    Lender
                  </button>
                  <button
                    aria-pressed={role === "borrower"}
                    onClick={() => setRole("borrower")}
                  >
                    <BorrowerSealIcon />
                    Borrower
                  </button>
                </div>
              </div>
              <ol className="guide" aria-label="Exit progress">
                {[
                  [
                    "Check locked reserve",
                    mode === "dry"
                      ? "$0 free · fully borrowed"
                      : "$9,917 free · partial cash",
                  ],
                  [
                    "Lender sets discount",
                    signed ? "Signed · terms locked" : "Set a limit and sign",
                  ],
                  [
                    "Borrower reviews savings",
                    request?.approved.includes("borrower")
                      ? "Signed · debt switch"
                      : "Co-sign the same message",
                  ],
                  [
                    "Reconciled receipt",
                    settled
                      ? "Settled · view balances"
                      : "Verify every balance",
                  ],
                ].map(([label, description], i) => (
                  <li key={label}>
                    <button
                      disabled={(i === 3 && !settled) || loading}
                      aria-current={i + 1 === step ? "step" : undefined}
                      onClick={() => {
                        if (i === 0) {
                          check(false);
                          setRole("lender");
                        }
                        if (i === 1) {
                          setRole("lender");
                          check(true);
                        }
                        if (i === 2) setRole("borrower");
                        document
                          .getElementById(i === 3 ? "receipt" : "order")
                          ?.scrollIntoView({ block: "start" });
                      }}
                    >
                      <span>
                        {completed[i] ? (
                          <CheckSealIcon size={20} />
                        ) : (
                          "0" + (i + 1)
                        )}
                      </span>
                      <span>
                        {label}
                        <small>{description}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              {settled && <Result r={settled} />}
              <div className="desk">
                <section
                  className="panel order"
                  id="order"
                  aria-busy={!!id && !request}
                >
                  <h2>
                    <Coin name="JLP" size={23} />
                    JLP Market <span className="badge ml-auto">Recorded</span>
                  </h2>
                  <div className="cash">
                    <div>
                      <small>PYUSD utilization</small>
                      <strong>{q ? pct(q.stats.utilization) : "—"}</strong>
                    </div>
                    {scenario}
                  </div>
                  <div className="routebox">
                    <div>
                      <small>
                        {role === "lender" ? "Exit supply" : "Repay debt"}
                      </small>
                      <div className="leg">
                        <b>16,000</b>
                        <span>
                          <Coin name="PYUSD" />
                          PYUSD
                        </span>
                      </div>
                    </div>
                    <div className="swap">
                      <ArrowFlowIcon />
                    </div>
                    <div>
                      <small>
                        {role === "lender" ? "Receive" : "New debt"}
                      </small>
                      <div className="leg">
                        <b className="green" title={q?.u}>
                          {q ? amount(q.u, 6) : "—"}
                        </b>
                        <span>
                          <Coin name="USDC" />
                          USDC
                        </span>
                      </div>
                    </div>
                  </div>
                  {role === "lender" ? (
                    <fieldset disabled={!!id || loading}>
                      <label className="slider">
                        Exit discount offer{" "}
                        <b>
                          {input.bountyBps} bp · {fmt(input.bountyBps / 100)}%
                        </b>
                        <input
                          aria-label="Exit discount offer"
                          type="range"
                          min="5"
                          max="50"
                          value={input.bountyBps}
                          onChange={(e) => {
                            check(true);
                            set({ ...input, bountyBps: +e.target.value });
                          }}
                        />
                      </label>
                      <div className="fields">
                        {(
                          [
                            ["minUSDC", "Min. USDC"],
                            ["minUsd", "USD floor"],
                          ] as const
                        ).map(([name, label]) => (
                          <label key={name}>
                            {label}
                            <input
                              inputMode="decimal"
                              value={input[name]}
                              onChange={(e) => {
                                check(true);
                                set({ ...input, [name]: e.target.value });
                              }}
                            />
                          </label>
                        ))}
                      </div>
                      {!request && (
                        <p className="hint">
                          Set the least you’ll accept. Both minimums must clear
                          before you can sign.
                        </p>
                      )}
                    </fieldset>
                  ) : (
                    q && (
                      <div className="terms">
                        <p>
                          Less debt vs. Jupiter{" "}
                          <b className="green">+{amount(q.rebate)} USDC</b>
                        </p>
                        <p>
                          JLP collateral{" "}
                          <b>{amount(q.stats.collateral, 0)} JLP</b>
                        </p>
                        <p>
                          Remaining PYUSD{" "}
                          <b>{fmt(+q.stats.debt / 1e6 - 16000, 6)}</b>
                        </p>
                        <p>
                          Borrow APY{" "}
                          <b>
                            {pct(q.oldApy)} → {pct(q.newApy)}
                          </b>
                        </p>
                        <p>
                          Stressed headroom <b>{amount(q.headroom)} USDC</b>
                        </p>
                      </div>
                    )
                  )}
                  <div className="routeinfo">
                    <BridgeArcIcon />
                    {request?.method === "loop"
                      ? "2-pass · no flash"
                      : "1-pass · Main Market flash"}
                    <span className="ml-auto green">0% fee</span>
                  </div>
                  {id && !request ? (
                    <p role="status">Loading request terms…</p>
                  ) : request ? (
                    <div className="approval">
                      {!expired && !settled && (
                        <p className="hint">
                          {request.approved.includes(role)
                            ? "Share the link or switch roles to add the second signature."
                            : role === "lender"
                              ? "Approve these terms to lock your payout."
                              : "Check your new debt. Both signatures settle this exit together."}
                        </p>
                      )}
                      <div className="between">
                        <span title={request.id}>
                          Request · {short(request.id)}
                        </span>
                      </div>
                      <div className="between">
                        <span title={request.messageHash}>
                          v0 · {short(request.messageHash)}
                        </span>
                        <button
                          onClick={() =>
                            perform(async () => {
                              await navigator.clipboard.writeText(
                                location.href,
                              );
                              copy(true);
                            })
                          }
                        >
                          {copied ? <CheckSealIcon /> : <CopyGlyphIcon />}
                          {copied ? "Copied" : "Copy link"}
                        </button>
                      </div>
                      <div className="between">
                        {(["lender", "borrower"] as const).map((r) => (
                          <span
                            key={r}
                            className={
                              request.approved.includes(r) ? "green" : ""
                            }
                          >
                            {r} ·{" "}
                            {request.approved.includes(r)
                              ? "signed"
                              : "pending"}
                          </span>
                        ))}
                      </div>
                      {!expired &&
                        !request.receipt &&
                        (request.approved.includes(role) ? (
                          <button
                            className="primary"
                            onClick={() =>
                              setRole(role === "lender" ? "borrower" : "lender")
                            }
                          >
                            Switch to{" "}
                            {role === "lender" ? "borrower" : "lender"}
                            <ArrowFlowIcon />
                          </button>
                        ) : (
                          <button
                            className="primary"
                            disabled={loading}
                            onClick={sign}
                          >
                            Approve as {role}
                            <CheckSealIcon />
                          </button>
                        ))}
                      <div className="between">
                        {expired
                          ? "Expired · reprice"
                          : request.receipt
                            ? "Completed"
                            : Math.max(
                                0,
                                Math.ceil((request.expires - now) / 1000),
                              ) + "s remaining"}
                        <button
                          disabled={loading}
                          onClick={() => {
                            reset();
                            document
                              .getElementById("workbench")
                              ?.scrollIntoView();
                          }}
                        >
                          <RefreshArcIcon />
                          New request
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {role === "borrower" ? (
                        <button
                          className="primary"
                          onClick={() => {
                            setRole("lender");
                            check(true);
                          }}
                        >
                          Set terms as lender <ArrowFlowIcon />
                        </button>
                      ) : (
                        <button
                          className="primary"
                          onClick={() => create()}
                          disabled={!q || loading || !!id}
                        >
                          {loading ? "Preparing…" : "Create exit request"}
                          <ArrowFlowIcon />
                        </button>
                      )}
                      <small className="note">
                        <SluiceGateIcon />
                        {role === "borrower"
                          ? "Open a lender’s link to co-sign"
                          : "5 min expiry · Both signatures required"}
                      </small>
                    </>
                  )}
                </section>
                <div className="right">
                  {q ? (
                    <>
                      <Fill q={q} />
                      <Risk q={q} />
                    </>
                  ) : (
                    <section className="panel empty">
                      {reason ? <VetoMarkIcon /> : <EscapementIcon />}
                      <h2>{reason ? "Price vetoed" : "Checking quote…"}</h2>
                      <p>
                        {reason.startsWith("No overlap")
                          ? "The lender’s minimum exceeds the borrower’s limit. Lower a minimum or increase the discount offer."
                          : reason}
                      </p>
                      {reason && (
                        <button className="secondary" onClick={() => reset()}>
                          Restore defaults
                        </button>
                      )}
                    </section>
                  )}
                </div>
              </div>
              {q && <Comparison q={q} />}
              {q && (
                <button className="textlink" onClick={() => navigate("Lab")}>
                  Test ordinary redemption and rollback <ExternalDiagonalIcon />
                </button>
              )}
            </>
          )}
        </div>
        {page === "Desk" && <VaultClosing />}
        <footer className="wrap">
          <span>Crossdraw v2 · Local simulation only</span>
          <span>
            {q && page !== "Radar"
              ? "CoinGecko snapshot · " + when(q.quotedAt)
              : "Kamino Lend · CoinGecko"}
          </span>
        </footer>
      </main>
    </>
  );
}
