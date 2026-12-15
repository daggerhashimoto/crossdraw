import { AsciiHero } from "./AsciiHero";
import {
  ArrowFlowIcon,
  BridgeArcIcon,
  EscapementIcon,
  ExternalDiagonalIcon,
  SluiceGateIcon,
} from "./icons";
import deployment from "../fixtures/devnet-deployment.json";

export function Overview() {
  const { signature, explorer } = deployment.proof;
  return (
    <>
      <section className="hero" aria-labelledby="headline">
        <AsciiHero />
        <div className="wrap">
          <div className="story">
            <div className="eyebrow">
              <SluiceGateIcon size={20} /> Kamino Lend · Atomic exit
              clearinghouse
            </div>
            <h1 id="headline">
              Exit a <span>100%-borrowed</span> pool in one{" "}
              <em>atomic transaction.</em>
            </h1>
            <p>
              When a Kamino reserve hits <strong>$0 free liquidity</strong>,
              lenders cannot withdraw. Crossdraw bridges{" "}
              <strong>0%-fee liquidity</strong> from Main Market so a borrower
              switches to cheaper debt and pays you out — atomically, in one
              co-signed v0 transaction.
            </p>
            <div className="actions">
              <a className="primary" href="#workbench">
                Run the live exit <ArrowFlowIcon />
              </a>
              <a className="secondary" href="/?devnet#proof">
                Inspect Devnet tx <ExternalDiagonalIcon size={16} />
              </a>
            </div>
            <ol className="beats">
              <li>
                <b>
                  <span>01</span>Locked
                </b>
                <p>$0 free PYUSD. Normal withdrawal fails with KLend 6008.</p>
              </li>
              <li>
                <b>
                  <span>02</span>Priced
                </b>
                <p>
                  CoinGecko’s 14d peg and JLP stress checks clear a{" "}
                  <strong>23.45 bp</strong> (0.23%) discount.
                </p>
              </li>
              <li>
                <b>
                  <span>03</span>Settled
                </b>
                <p>
                  One v0 tx pays the lender at 0% flash fee. Borrower saves{" "}
                  <strong>+$33.73</strong> on day 0.
                </p>
              </li>
            </ol>
          </div>
        </div>
      </section>
      <div className="ledger">
        <div className="wrap">
          <span>
            <BridgeArcIcon /> Mainnet slot <b>481894479</b>
          </span>
          <span>
            <b>1,135 B</b> · <b>362,586 CU</b>
          </span>
          <a href={explorer} target="_blank" rel="noreferrer">
            Devnet{" "}
            <b>
              {signature.slice(0, 4)}…{signature.slice(-4)}
            </b>{" "}
            <ExternalDiagonalIcon size={14} />
          </a>
          <span>
            <EscapementIcon /> CoinGecko 14d stress
          </span>
        </div>
      </div>
    </>
  );
}
