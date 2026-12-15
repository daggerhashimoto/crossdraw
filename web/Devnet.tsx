import { useEffect, useState } from "react";
import {
  ArrowFlowIcon,
  BorrowerSealIcon,
  CheckSealIcon,
  ClusterNodeIcon,
  CopyGlyphIcon,
  CrossdrawMark,
  ExternalDiagonalIcon,
  LenderSealIcon,
  ReceiptStampIcon,
  SluiceGateIcon,
  WalletKeyIcon,
} from "./icons";
import { VaultClosing } from "./VaultClosing";
import { amount, api, pct, short } from "./client";
import { Coin } from "./insights";
import { Environment } from "./Environment";
import {
  wallets,
  connect,
  watchWallets,
  signIntent,
  signPacket,
  verifyIntent,
  type Connected,
} from "./wallet";
import type { SessionView, Status } from "../src/server/devnet";
import type { Role } from "../src/devnet/prep";
import deployment from "../fixtures/devnet-deployment.json";
import { U } from "../src/devnet/intent";
import "./devnet.css";

const initialId = new URLSearchParams(location.search).get("devnet") ?? "";
const explorer = (address: string, type = "address") =>
  "https://explorer.solana.com/" + type + "/" + address + "?cluster=devnet";
const endpoint = (id: string) => "devnet/intents/" + encodeURIComponent(id);

function Market({ status, error }: { status?: Status; error: string }) {
  return (
    <section className="panel" id="markets">
      <div className="between">
        <h2>
          <ClusterNodeIcon />
          Devnet markets
        </h2>
        {status && !error && (
          <span className="network">
            <i />
            Slot {status.slot}
          </span>
        )}
      </div>
      {error ? (
        <p role="alert" className="amber">
          {error}
        </p>
      ) : (
        <>
          <div className="dev-markets" aria-busy={!status}>
            <div>
              <a
                className="source"
                href={explorer(deployment.reserves.py)}
                target="_blank"
                rel="noreferrer"
              >
                devJLP Market <ExternalDiagonalIcon size={13} />
              </a>
              <strong>
                {status ? amount(status.available) : "—"}
                <small>devPYUSD free</small>
              </strong>
              <small>
                {status ? pct(status.utilization) : "—"} utilization
              </small>
            </div>
            <div>
              <a
                className="source"
                href={explorer(deployment.reserves.flash)}
                target="_blank"
                rel="noreferrer"
              >
                devMain Market <ExternalDiagonalIcon size={13} />
              </a>
              <strong>
                {status ? amount(status.capacity) : "—"}
                <small>devPYUSD</small>
              </strong>
              <small>
                Flash capacity · {status ? status.flashFeeSf + "%" : "—"} fee
              </small>
            </div>
          </div>
          <div className="between dev-line">
            <small>Active lookup table</small>
            {status ? (
              <a
                className="source"
                href={explorer(status.lut)}
                target="_blank"
                rel="noreferrer"
              >
                {short(status.lut)} <ExternalDiagonalIcon size={13} />
              </a>
            ) : (
              <small role="status">Reading KLend accounts…</small>
            )}
          </div>
        </>
      )}
    </section>
  );
}
function Proof({
  receipt: r,
  recorded,
}: {
  recorded: boolean;
  receipt: Pick<
    NonNullable<SessionView["receipt"]>,
    | "signature"
    | "explorer"
    | "slot"
    | "txBytes"
    | "computeUnits"
    | "pre"
    | "post"
    | "delta"
  >;
}) {
  const changes = [
    ["devJLP · devPYUSD cash", "cashPYUSD"],
    ["devMain · devPYUSD cash", "cashMain"],
    ["devJLP collateral", "collateralJLP"],
    ["Borrower · devPYUSD debt", "debtPYUSD"],
    ["Borrower · devUSDC debt", "debtUSDC"],
    ["Lender · devUSDC received", "lenderUSDC"],
  ];
  return (
    <section className="panel" id="proof">
      <div className="between">
        <h2>
          <ReceiptStampIcon />
          Verified onchain proof
        </h2>
        <span className="badge ok">
          <CheckSealIcon />
          {recorded ? "Recorded proof" : "Confirmed"}
        </span>
      </div>
      <a
        className="dev-signature"
        href={r.explorer}
        target="_blank"
        rel="noreferrer"
      >
        {r.signature}
        <ExternalDiagonalIcon />
      </a>
      <div className="metrics">
        <div>
          <small>Slot</small>
          <b>{r.slot}</b>
        </div>
        <div>
          <small>Signed v0</small>
          <b>{r.txBytes} bytes</b>
        </div>
        <div>
          <small>Compute</small>
          <b>{r.computeUnits.toLocaleString("en-US")} CU</b>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Onchain balances</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {changes.map(([label, key]) => (
            <tr key={key}>
              <td>{label}</td>
              <td className={r.delta[key] !== "0" ? "green" : ""}>
                {Number(r.delta[key]) > 0 ? "+" : ""}
                {amount(r.delta[key], r.delta[key] === "0" ? 2 : 6)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Stuck reserve · {amount(r.pre.cashPYUSD)} → {amount(r.post.cashPYUSD)}{" "}
        devPYUSD available
      </p>
    </section>
  );
}

export function Devnet() {
  const [id, setId] = useState(initialId);
  const [role, setRole] = useState<Role>(id ? "borrower" : "lender");
  const [choices, setChoices] = useState(wallets);
  const [wallet, setWallet] = useState<Connected>();
  const [status, setStatus] = useState<Status>();
  const [rpcError, setRpcError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [session, put] = useState<SessionView>();
  const [prepped, setPrepped] = useState("");
  const [copied, setCopied] = useState(false);
  const [now, tick] = useState(Date.now());
  const user = wallet?.account.address;
  const lender = role === "lender";
  const packet = session?.packet;
  const expired = session && session.intent.expires <= now;
  const done = session?.sent;
  useEffect(() => watchWallets(() => setChoices(wallets())), []);
  useEffect(() => {
    if (location.hash === "#proof")
      document.getElementById("proof")?.scrollIntoView({ behavior: "instant" });
  }, []);
  useEffect(
    () =>
      wallet?.features["standard:events"]?.on("change", ({ accounts }) => {
        if (accounts && !accounts.some((a) => a.address === user))
          setWallet(undefined);
      }),
    [wallet, user],
  );
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    async function browserStatus(): Promise<Status> {
      const res = await fetch("https://api.devnet.solana.com", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      if (!res.ok) throw Error("Devnet RPC unavailable");
      const json = (await res.json()) as {
        result?: {
          context: { slot: number };
          value: Array<{ data: [string, string] } | null>;
        };
      };
      if (!json.result?.value?.[0] || !json.result.value[1])
        throw Error("Devnet RPC unavailable");
      const dec = (b64: string) =>
        Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const u64 = (b: Uint8Array, o: number) => {
        let v = 0n;
        for (let i = 7; i >= 0; i--) v = (v << 8n) + BigInt(b[o + i]);
        return v;
      };
      const u128 = (b: Uint8Array, o: number) => {
        let v = 0n;
        for (let i = 15; i >= 0; i--) v = (v << 8n) + BigInt(b[o + i]);
        return v;
      };
      const py = dec(json.result.value[0].data[0]);
      const fl = dec(json.result.value[1].data[0]);
      const avail = u64(py, 224);
      const borrowed = u128(py, 232);
      const total =
        avail * (1n << 60n) +
        borrowed -
        u128(py, 344) -
        u128(py, 360) -
        u128(py, 376);
      return {
        available: String(avail),
        utilization: total > 0n ? Number(borrowed) / Number(total) : 1,
        capacity: String(u64(fl, 224)),
        flashFeeSf: String(u64(fl, 4904)),
        slot: json.result.context.slot,
        lut: deployment.lut,
        faucet: false,
      };
    }
    async function refresh() {
      try {
        const s = await api<Status>("devnet/status").catch(browserStatus);
        if (active) {
          setStatus(s);
          setRpcError("");
        }
      } catch {
        if (active) setRpcError("Devnet RPC unavailable. Retrying in 15s.");
      }
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [prepped, done]);
  useEffect(() => {
    if (!id || pending || session?.receipt || session?.review) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const view = await api<SessionView>(endpoint(id));
        if (active) put(view);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
      if (active) timer = setTimeout(poll, 2000);
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, pending, session?.receipt?.signature, session?.review]);
  async function perform(label: string, action: () => Promise<void>) {
    setPending(label);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending("");
    }
  }
  async function prepare() {
    if (!wallet) return;
    const p = await api<{ id: string; wire: string; messageHash: string }>(
      "devnet/prep",
      { role, user },
    );
    const wire = await signPacket(wallet, p);
    const result = await api<{ signature: string }>("devnet/prepare", {
      id: p.id,
      wire,
    });
    setPrepped(result.signature);
  }
  async function create() {
    if (!wallet) return;
    const s = await api<SessionView>(
      "devnet/intents",
      await signIntent(wallet),
    );
    put(s);
    tick(Date.now());
    setId(s.intent.id);
    history.replaceState(null, "", "/?devnet=" + s.intent.id);
  }
  async function sign() {
    if (!wallet || !session) return;
    await verifyIntent(session);
    const s = lender
      ? session
      : await api<SessionView>(endpoint(id) + "/assemble", { borrower: user });
    put(s);
    if (!s.packet) throw Error("Missing transaction. Assemble again.");
    const wire = await signPacket(wallet, s.packet, s);
    put(
      await api<SessionView>(endpoint(id) + "/sign", {
        wire,
        messageHash: s.packet.messageHash,
      }),
    );
  }
  const wrongWallet =
    session &&
    user &&
    (lender
      ? user !== session.intent.lender
      : user === session.intent.lender ||
        (session.borrower && session.borrower !== user));
  const ready = wallet && !pending && !expired && !wrongWallet;
  const canSign = ready && (lender ? packet?.partial : !packet?.partial);
  const proofLink = done && !session.receipt ? "#wallet" : "#proof";
  const intentLink = done ? proofLink : "#intent";
  const step = packet?.partial || done ? 3 : id ? 2 : wallet ? 1 : 0;
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="/">
            <CrossdrawMark size={32} />
            Crossdraw
          </a>
          <nav>
            <a href="#wallet">
              <WalletKeyIcon />
              Wallet & intent
            </a>
            <a href="#markets">
              <ClusterNodeIcon />
              Live markets
            </a>
            <a href={proofLink}>
              <ReceiptStampIcon />
              Onchain proof
            </a>
          </nav>
          <Environment devnet />
        </div>
      </header>
      <main className="wrap devnet">
        <div className="pagehead">
          <div>
            <h1>Cross-market flash exit</h1>
            <p>
              Solana Devnet · Test tokens only. Use two wallets with test SOL.
              CoinGecko prices are mainnet references.
            </p>
          </div>
          <div className="seg roles">
            {(["lender", "borrower"] as const).map((r) => (
              <button
                key={r}
                aria-pressed={role === r}
                disabled={!!pending}
                onClick={() => {
                  setRole(r);
                  setWallet(undefined);
                  setError("");
                  setPrepped("");
                }}
              >
                {r === "lender" ? (
                  <>
                    <LenderSealIcon />
                    Lender
                  </>
                ) : (
                  <>
                    <BorrowerSealIcon />
                    Borrower
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
        <ol className="guide" aria-label="Devnet settlement">
          {[
            ["Prepare positions", "Connect a Devnet wallet", "#wallet"],
            ["Lender signs intent", "Share a 10-minute link", intentLink],
            ["Borrower accepts", "Simulate and sign", intentLink],
            ["Lender sends", "Verify the receipt", intentLink],
          ].map(([name, hint, anchor], i) => (
            <li key={name}>
              <a href={anchor} aria-current={step === i ? "step" : undefined}>
                <span>
                  {step > i || session?.receipt ? (
                    <CheckSealIcon size={20} />
                  ) : (
                    "0" + (i + 1)
                  )}
                </span>
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
              </a>
            </li>
          ))}
        </ol>
        <div className="desk">
          <section className="panel order dev-order" id="wallet">
            <div className="between">
              <h2>
                <WalletKeyIcon />
                {lender ? "Lender exit" : "Borrower refinance"}
              </h2>
              <span className="badge">1 pass · 0% flash fee</span>
            </div>
            <div className="routebox">
              <div>
                <small>{lender ? "Redeem direct claims" : "Reduce debt"}</small>
                <div className="leg">
                  <b>16,000</b>
                  <span>
                    <Coin name="PYUSD" />
                    devPYUSD
                  </span>
                </div>
              </div>
              <div className="swap">
                <ArrowFlowIcon />
              </div>
              <div>
                <small>{lender ? "Receive" : "Borrow and pay lender"}</small>
                <div className="leg">
                  <b className="green">{amount(String(U), 6)}</b>
                  <span>
                    <Coin name="USDC" />
                    devUSDC
                  </span>
                </div>
              </div>
            </div>
            {done ? (
              <div>
                {session.receipt ? (
                  <h2 className="green">
                    <CheckSealIcon />
                    Settled on Devnet
                  </h2>
                ) : (
                  <p className="amber">
                    {session.review
                      ? "Could not verify settlement. Check the transaction before retrying."
                      : "Confirming and checking balances…"}
                  </p>
                )}
                <a
                  href={explorer(done, "tx")}
                  target="_blank"
                  rel="noreferrer"
                  className="source"
                >
                  View transaction <ExternalDiagonalIcon size={14} />
                </a>
              </div>
            ) : (
              <>
                <div>
                  <h2>Connect a Devnet wallet</h2>
                  {user ? (
                    <div className="between dev-wallet">
                      <small>
                        {wallet?.name} · {short(user)}
                      </small>
                      <button
                        className="textlink"
                        disabled={!!pending}
                        onClick={() => {
                          setWallet(undefined);
                          setPrepped("");
                        }}
                      >
                        Change
                      </button>
                    </div>
                  ) : choices.length ? (
                    <div className="tools">
                      {choices.map((w, index) => (
                        <button
                          className="secondary"
                          key={index}
                          disabled={!!pending}
                          onClick={() =>
                            perform("Connecting…", async () =>
                              setWallet(await connect(w)),
                            )
                          }
                        >
                          Connect {w.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p>
                      Open in a browser with a Wallet Standard extension such as
                      Phantom, Backpack or Solflare. Select Devnet and fund it
                      with test SOL.
                    </p>
                  )}
                  {wrongWallet && (
                    <p className="amber">Connect the wallet for this role.</p>
                  )}
                </div>
                <div className="dev-line">
                  <h2>
                    <SluiceGateIcon />
                    Test position faucet
                  </h2>
                  <p>
                    {lender
                      ? "Mint and deposit 16,000 devPYUSD for direct cTokens."
                      : "After the lender deposits, supply 2,000 devJLP and borrow the available devPYUSD."}{" "}
                    Your wallet covers fees and account rent.
                  </p>
                  {prepped ? (
                    <a
                      className="source"
                      href={explorer(prepped, "tx")}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Position ready <ExternalDiagonalIcon size={14} />
                    </a>
                  ) : !status || status.faucet ? (
                    <button
                      className="secondary"
                      disabled={!status || !ready || !!packet}
                      onClick={() => perform("Preparing position…", prepare)}
                    >
                      {status
                        ? "Prepare " + role + " position"
                        : "Checking local authority…"}
                    </button>
                  ) : (
                    <p>
                      Local mint authority unavailable. Use existing positions.
                    </p>
                  )}
                </div>
                <div className="dev-line" id="intent">
                  <h2>{id ? "Co-sign the exit" : "Share an exit intent"}</h2>
                  {!id ? (
                    lender ? (
                      <>
                        <p>
                          Sign an off-chain message and send the link to the
                          borrower. After they accept, verify the transaction
                          and sign last.
                        </p>
                        <button
                          disabled={!ready}
                          className="primary"
                          onClick={() => perform("Signing intent…", create)}
                        >
                          Sign lender intent
                        </button>
                      </>
                    ) : (
                      <p>
                        Open the link from your lender to review and accept
                        their intent.
                      </p>
                    )
                  ) : (
                    session && (
                      <>
                        <div className="between dev-wallet">
                          <small>
                            {expired
                              ? "Expired"
                              : Math.ceil(
                                  (session.intent.expires - now) / 1000,
                                ) + "s remaining"}
                          </small>
                          <button
                            className="textlink"
                            onClick={() =>
                              perform("Copying…", async () => {
                                await navigator.clipboard.writeText(
                                  location.href,
                                );
                                setCopied(true);
                              })
                            }
                          >
                            <CopyGlyphIcon />
                            {copied ? "Copied" : "Copy intent link"}
                          </button>
                        </div>
                        <p>Lender · {short(session.intent.lender)}</p>
                        {session.borrower && (
                          <p>Borrower · {short(session.borrower)}</p>
                        )}
                        {packet && (
                          <>
                            <p>
                              v0 message SHA-256 · valid through block{" "}
                              {packet.lastValidBlockHeight}
                            </p>
                            <code>{packet.messageHash}</code>
                          </>
                        )}
                        <p>
                          {packet?.partial
                            ? "Borrower signed. The lender verifies this message and signs last."
                            : "Waiting for a borrower signature."}
                        </p>
                        <button
                          disabled={!canSign}
                          className="primary"
                          onClick={() =>
                            perform(
                              lender
                                ? "Verifying and settling…"
                                : "Simulating and signing…",
                              sign,
                            )
                          }
                        >
                          {lender
                            ? "Verify, sign and send"
                            : packet?.partial
                              ? "Awaiting lender"
                              : "Accept and sign"}
                        </button>
                      </>
                    )
                  )}
                </div>
              </>
            )}
            {pending && <p role="status">{pending}</p>}
            {error && (
              <div role="alert" className="warn">
                {error}
              </div>
            )}
            {id && (
              <a className="textlink" href="/?devnet">
                New Devnet request
              </a>
            )}
          </section>
          <div className="right">
            <Market status={status} error={rpcError} />
            {(!done || session?.receipt) && (
              <Proof
                recorded={!session?.receipt}
                receipt={session?.receipt ?? deployment.proof}
              />
            )}
          </div>
        </div>
      </main>
      <VaultClosing />
    </>
  );
}
