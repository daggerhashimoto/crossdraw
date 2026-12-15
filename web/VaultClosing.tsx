import { useState } from "react";
import deployment from "../fixtures/devnet-deployment.json";
import {
  ArrowFlowIcon,
  BridgeArcIcon,
  CheckSealIcon,
  CopyGlyphIcon,
  ExternalDiagonalIcon,
} from "./icons";

export function VaultClosing() {
  const [status, setStatus] = useState("");
  const { proof } = deployment;
  async function copy() {
    try {
      await navigator.clipboard.writeText("pnpm prove");
      setStatus("Copied");
      setTimeout(() => setStatus(""), 2200);
    } catch {
      setStatus("Select the command to copy it manually");
    }
  }
  return (
    <section className="vault" aria-label="One-pass settlement">
      <img src="/art/vault-arch-ascii.png" width="2400" height="1350" alt="" />
      <div className="wrap">
        <div className="story">
          <div className="eyebrow">
            <BridgeArcIcon size={22} /> Main Market · 0% flash fee
          </div>
          <h2>
            One pass. <em>Both sides clear.</em>
          </h2>
          <p>
            Main Market lends 16,000 PYUSD just long enough to unlock the
            reserve. The redemption repays the bridge in full. If any step
            fails, every balance change rolls back.
          </p>
          <ol>
            {[
              "FlashBorrow",
              "Repay",
              "Redeem",
              "FlashRepay",
              "Borrow",
              "Pay",
            ].map((step, i) => (
              <li key={step}>
                {i > 0 && <ArrowFlowIcon size={14} />}
                {step}
              </li>
            ))}
          </ol>
          <dl>
            <div>
              <dt>Local LiteSVM</dt>
              <dd>1,135 B · 362,586 CU</dd>
            </div>
            <div>
              <dt>Solana Devnet</dt>
              <dd>
                {proof.txBytes} B · {proof.computeUnits.toLocaleString("en-US")}{" "}
                CU · slot {proof.slot}
              </dd>
            </div>
          </dl>
          <div className="actions">
            <button
              className="secondary"
              onClick={copy}
              aria-label="Copy pnpm prove"
            >
              <code>pnpm prove</code>
              {status === "Copied" ? <CheckSealIcon /> : <CopyGlyphIcon />}
            </button>
            <a
              className="source"
              href={proof.explorer}
              target="_blank"
              rel="noreferrer"
            >
              Devnet Explorer <ExternalDiagonalIcon size={16} />
            </a>
          </div>
          <small role="status">{status}</small>
        </div>
      </div>
    </section>
  );
}
