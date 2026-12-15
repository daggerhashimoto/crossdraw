# Crossdraw v2

**A lender can exit a fully borrowed Kamino reserve if a borrower agrees to switch debt.** In our local proof the reserve starts and ends with zero free PYUSD. The lender trades a discount for immediacy. The borrower keeps their JLP and takes on **33.731087 less USDC debt** than the recorded Jupiter solo benchmark.

[Live app (crossdraw.xyz)](https://crossdraw.xyz) · [Proof and hashes](docs/proof.md) · [CLI receipt](docs/receipt.json)

[![Crossdraw overlooking the canal lock, with the three steps from a locked reserve to settlement](docs/screenshots/hero.png)](docs/screenshots/hero.png)

## Run it locally

Node 22.22.3 and pnpm 10.33.4 were used on macOS arm64. Use a platform supported by the pinned LiteSVM native addon. No wallet, RPC or API key is needed to replay.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm prove
pnpm typecheck
pnpm build
pnpm dev
```

Open [the local workbench](http://127.0.0.1:5173). The Vite client and local Node + LiteSVM API share this origin. For hosted web access at [crossdraw.xyz](https://crossdraw.xyz), `src/worker/index.ts` serves the built UI, runs the CoinGecko pricing and 52-market radar engines at the edge, reconciles against the exported LiteSVM proof fixture, and queries live Solana Devnet telemetry.

### Try both sides in two minutes

1. Choose **Run the live exit** in Local LiteSVM. Keep **$0 free**. The pool has lent out all its PYUSD, so the lender cannot withdraw 16,000 PYUSD.
2. As **Lender**, review the minimum payout and choose **Create exit request**, then **Approve as lender**. The default offer clears at a 0.2345% discount.
3. **Switch to borrower** or use **Copy link** in a second browser profile. Compare the new USDC debt with Jupiter. Choose **Approve as borrower** to sign the same v0 message. Main Market lends the missing PYUSD at a 0% flash fee and gets it back in the same transaction.
4. Check the lender’s payout and the unchanged PYUSD balances. **Receipt** downloads the signed transaction, base units, logs and pricing evidence.

[![Lender workbench with the clearing scale, Jupiter benchmark and CoinGecko peg history](docs/screenshots/workbench.png)](docs/screenshots/workbench.png)

In **Proof Lab**, try ordinary redemption and the zero-seed loop at **$0 free**. Both hit KLend error 6008. Force the last transfer failure to see rollback, then reject a hard USD floor. Start a new scenario at **$9,917 free** and compare the two-pass route and 4k control.

**52-Market Radar** switches between recorded and live Kamino data. **Refresh CoinGecko** requests fresh evidence separately. Inspect **Asset risk** to see which feeds fail. Live scanning never changes a signed replay.

[Borrower review](docs/screenshots/borrower.png) · [Settlement receipt](docs/screenshots/receipt.png) · [Crunch radar](docs/screenshots/radar.png) · [Mobile overview](docs/screenshots/mobile.png)

## Settle on Solana Devnet

Select **Solana Devnet** in the top bar or **Inspect Devnet tx** in the overview. **Local LiteSVM** remains the default. The [finalized Devnet exit](https://explorer.solana.com/tx/4f4xdeLUxh81g6DTXF6A6CDkjRDvUGPc4EY4HNuSdscGf6stL55CDH8xyCJJreEsj3GBszMRopsPjHzYM2Zdsjg1?cluster=devnet) used one v0 transaction at slot **533437191**, **943 bytes** and **360,150 CU**. Ordinary redemption hit KLend 6008 in simulation. The exit retired 16,000 devPYUSD of debt, paid 15,968.856646 devUSDC and left the stuck reserve at zero. The bridge charged zero flash fee. Solana transaction fees still apply.

[![Live Devnet reserve telemetry beside the wallet flow and confirmed transaction balances](docs/screenshots/devnet.png)](docs/screenshots/devnet.png)

| Deployed account | Solana Devnet address |
| --- | --- |
| devJLP Market | `3WetwjiULcThSv7XCu8krczaBYR6rh9hCsEFCo8PKSSP` |
| devMain Market | `GAh1yJdNDzSRRg2KAeFZaa3tyLHU8A2Wsu3g52VkzQ7v` |
| devJLP / devPYUSD reserve | `EmXGjcmaKb1iojjTCDCWC9xsSX1exWNDdt9422KQEXvH` |
| devJLP / devUSDC reserve | `BFKBc9Z28fNs1vUVNynnkE3kdvk5BDdzYJkozZw9zpBz` |
| devJLP / devJLP reserve | `27tcVgUutrdY44gFxRWCQjCSYEG3rfPYuaeACkSNPuy4` |
| devMain / devPYUSD reserve | `Bqu9BymyozttUBVCsyqijZEHvopN41e9qgWswngXY77N` |
| devPYUSD mint · Token-2022 | `AaQC6jqB9Zs2qRiHguewpFEDnAnFB8N7GHaexhMcqN1g` |
| devUSDC mint · SPL | `GYWcNMHQgRrN49UwcX7KLZ737oi89FeaHdMq7RKe5zd9` |
| devJLP mint · SPL | `8pomTLF68E6aCPzGvqTruCoFy6S4tpnPkaRXgDZDRCPK` |
| Lookup table | `6TEgaeBSXM5RZJRZEwPuuX5rJZTDg2uMvNUZYcPYfjrF` |

These six-decimal test mints have no dollar redemption value. The fixed test fill follows the local example. CoinGecko marks refer to mainnet assets only. The [proof notes](docs/proof.md#solana-devnet) explain the Devnet Pyth proxies, account deltas and wallet test.

### Two-wallet walkthrough

1. Run `pnpm dev`. Open the [Devnet workbench](http://127.0.0.1:5173/?devnet) in two browser profiles on this machine. Use distinct Wallet Standard accounts with test SOL for rent and fees. Switch both wallets to Devnet. The extension must support message and v0 transaction signing.
2. As **Lender**, connect and choose **Prepare lender position**. Approve the mint and direct deposit. Choose **Sign lender intent** and copy the ten-minute link to the second profile. This step signs only a message.
3. In the second profile, connect as **Borrower**, then **Prepare borrower position**. Approve supplying 2,000 devJLP and borrowing the free devPYUSD. **Accept and sign** loads current accounts, simulates a fresh packet and collects the borrower signature.
4. In the lender profile, check the borrower and compare the v0 SHA-256 with the other profile. Choose **Verify, sign and send**. Both profiles show the confirmed receipt after reconciliation. If the blockhash expires, the borrower can accept again while the intent is valid. Both must sign the new message. The local server stores requests in memory.

Use existing funded positions to skip preparation. The faucet requires a local file matching the mint authority. Set `DEVNET_AUTHORITY_KEYPAIR` or `DEVNET_KEYPAIR_PATH` to its **path** outside the checkout. The fallback is `~/.config/solana/id.json`. Never paste private keys into the app or configuration. A read-only viewer needs no key. `SOLANA_DEVNET_RPC_URL` defaults to the public Devnet endpoint. The server checks the genesis hash.

### Reproduce with the deployment authority

```sh
pnpm devnet:setup
pnpm devnet:prove
pnpm smoke          # against a running pnpm dev, both environments
pnpm smoke --capture # same checks and seven screenshots in docs/screenshots/
pnpm devnet:smoke   # optional, two test wallets and another live settlement
```

Setup reuses the [public deployment](fixtures/devnet-deployment.json) and creates missing entries when bootstrapping. For an independent deployment, start with the fixture absent in a separate checkout. Run setup and proof before opening the app. The live commands spend test SOL and create persistent test positions. Run one pair at a time against the shared reserve. The CLI proof replaces the fixture receipt only after checking the confirmed transaction and balances. Restart the server after replacing the fixture. The normal test suite and demo remain offline.

## How Solana is used

The [settlement code](src/settlement) loads captured mainnet KLend and Farms binaries, lending markets, mints, vaults, Scope accounts and two lookup tables in LiteSVM. A normal KLend deposit creates direct cPYUSD. A separate overcollateralized obligation owes PYUSD. Both disposable signers start the settlement with zero spendable stables. Only setup uses synthetic endowments. No transactions go to mainnet.

```mermaid
flowchart LR
  A[CoinGecko + GeckoTerminal] --> C[Risk limits]
  B[Jupiter solo quote] --> C
  K[KLend positions and rates] --> C
  C --> D[Integer clearing band]
  D --> E[One v0 message / two signatures]
  E --> F[Simulate and execute in LiteSVM]
  F --> G[Reconcile or roll back]
```

Main Market lends 16,000 PYUSD at its recorded zero flash fee. The lender repays that much of the borrower's JLP Market obligation, freeing cash for a single redemption. The redemption repays Main Market. The borrower draws the agreed USDC and sends it to the lender. The fallback instead recycles 8,000 PYUSD twice. All economic steps fit one signed transaction in either case.

| Local replay | Bytes | Accounts | CU | Result |
| --- | ---: | ---: | ---: | --- |
| Flash, 0 free | 1,135 | 34 | 362,586 | Health factor 2.062013 |
| Flash, 9,917 free | 1,135 | 34 | 362,915 | Health factor 3.333645 |
| Loop, 0 free | 1,115 | 29 | 30,280 | InsufficientLiquidity 6008 |
| Loop, 9,917 free | 1,115 | 29 | 453,119 | Same balances as seeded flash |
| Last transfer fails, dry / seeded | 1,135 | 34 | 362,674 / 363,003 | Every economic account restored |

Finalized account slot **481894479**. Snapshot SHA-256 `7d65ec3c34eaf320fe6825d253afbefe22ac8d5216710fe9d406a65307e945b9`. Signed size includes the memo, compute budget, lookup references and two signatures. Limits are 1,232 bytes and 1.4M CU.

Every successful run burns **14,074,545,444 cPYUSD base units** for exactly **16,000,000,000 PYUSD base units** of debt reduction. USDC debt and lender USDC both rise **15,968,856,646**, and the USDC reserve loses the same amount. JLP collateral, both PYUSD vaults, both PYUSD accounting balances, queues and fee vaults have zero delta. The lender pays 10,000 lamports. The exit discount and network cost still apply when the flash fee is zero.

## How CoinGecko API is used

[CoinGecko](https://www.coingecko.com/en/api) prices constrain both sides. [GeckoTerminal](https://www.geckoterminal.com/) supplies independent pool observations for the recorded replay. The [client](src/pricing/coingecko.ts) binds prices to Solana mints. The [engine](src/pricing/engine.ts) uses source time in recorded mode and wall time for live analysis.

| Evidence | API path under /api/v3 |
| --- | --- |
| USD mark and last update | `/simple/token_price/solana?contract_addresses={mint}&vs_currencies=usd&include_last_updated_at=true` |
| Synchronized historical USD observations | `/coins/solana/contract/{mint}/market_chart?vs_currency=usd&days=14` |
| Onchain comparison | `/onchain/simple/networks/solana/token_price/{mint}?include_last_trade_timestamp=true` |
| Pool reserves and 24h volume | `/onchain/networks/solana/tokens/{mint}/pools` |
| Candles | `/onchain/networks/solana/tokens/{mint}/ohlcv/{hour,day}` |

The recorded public run used CoinGecko v3 marks and charts via a keyless Jina JSON reader because direct TLS failed here. Keyless v3 onchain requests returned 401. Actual pool data came from `https://api.geckoterminal.com/api/v2` using `/simple/networks/solana/token_price/{mint}`, `/networks/solana/tokens/{mint}/pools`, `/networks/solana/pools/{pool}/ohlcv/{hour,day}` with the matching base or quote side and `/networks/solana/pools/{pool}/trades` for freshness. Each [asset record](fixtures/coingecko-snapshot.json) lists the successful URLs. Pool TVL is a depth proxy. A quoted trade still requires a venue.

For optional live access see [.env.example](.env.example). Demo uses api.coingecko.com. Pro and Analyst use pro-api.coingecko.com. Only the server sends the API key to CoinGecko. Without one, public GeckoTerminal requests are paced and can take minutes. Use `CG_PUBLIC_READER=1 pnpm dev` to opt into the reader for public CoinGecko GETs. Missing observations leave affected bands unavailable.

- **Peg stress** uses absolute PYUSD/USDC deviation from one at 335 matched hourly timestamps. P95 8.8372 bps, P99 9.8927 bps and maximum 11.8211 bps. Round P99 up and add a two-basis-point liquidity adjustment from the weakest pool's TVL or volume. The stressed replacement price is the USDC mark increased by 12 bps.
- **Collateral stress** uses 359 completed hourly JLP closes. Worst rolling peak-to-trough losses were 12.1369% over 24h and 18.7053% over 7d. Annualized realized volatility was 61.6742%. The haircut takes the largest of both losses, the 7d loss on daily closes and a 2.33-sigma one-day shock. A 70% user LTV further limits the position. KLend independently prices and checks the loan with Scope.
- **Lender floor** takes the largest of the explicit net USDC minimum, USD minimum divided by the replacement mark rounded up, and marked face discounted by the bounty and waiting cost. The default uses 30 bps, 72 hours at 6% assumed opportunity APY and a 0.01 USDC cost buffer. The hypothetical sale for 15,999.347955 USDC requires a withdrawal that fails. If ordinary withdrawal is available, the engine defers to it.
- **Borrower ceiling** takes the tightest of user debt caps, stressed USD cap, haircut-adjusted headroom after remaining PYUSD debt, protocol headroom, discounted face and strict solo improvement. [Jupiter exact-in](fixtures/jupiter.json) quoted 16,002.588311 USDC for at least 16,000.000577 PYUSD. Crediting 578 micro-USDC for surplus gives a 16,002.587733 benchmark. This estimates the swap leg of a standalone refinance. No native Kamino swap was executed and no best-route guarantee is implied.
- **Clear** at the integer midpoint rounded down. The default 15,950.511388–15,987.201905 USDC overlap clears at **15,968.856646**, a 23.4468 bp discount to CoinGecko face and **33.731087 USDC** of immediate debt savings. Break-even is zero hours. Variable APY savings are shared with solo refinancing and excluded from the rebate. The code recomputes rates at post-fill utilization.
- **Vetoes** include missing or stale marks and trades, over 75 bps mark-to-DEX divergence, weak depth or volume, sparse history, excessive peg or collateral stress, invalid solo output and disjoint limits. The independent [original marks](marks.json) check rejects 16,001 × $0.999626 = $15,995.015626 against $16,000.

## Scope and risks

The [scanner](src/scanner/kamino.ts) reads the Kamino registry, metrics for all 52 captured markets, statistics and raw reserve configurations for stable candidates. It checks ≥90% utilization, a cheaper liquid sibling and external Main Market capacity by mint and fee. The radar's 30 bp screening bands are indicative. The verified settlement is direct JLP Market cPYUSD against JLP-backed PYUSD debt switching to USDC. Other currencies, obligation-held supply and vault shares have no execution path here.

Both environments are unaudited. Local LiteSVM uses synthetic positions, server-held test signers, five-minute requests and solo role switching. Devnet uses real transactions with test assets and two independent wallet signatures. A private link alone cannot authorize settlement. A memo binds consent but cannot enforce prices or balances on mainnet. Before real funds, implement audited in-transaction assertions, fresh executable alternatives, operational controls and an independent review.

See [proof notes](docs/proof.md) for fixture refresh, limits and verification commands. Token icons came from Jupiter's public mint metadata. The original design and research notes remain below.

<details>
<summary>Original design and research, before v2</summary>

# Crossdraw — Trading research, 15 Dec 2026
**Research hypothesis, not a product or executed trade.** Two signed intents: “exit my PYUSD supply into USDC” and “switch my PYUSD debt to USDC without selling JLP.” A curator with redeemable, unencumbered supply and an independent borrower with approved collateral, different currency risk accepted and enough debt are required. No fabricated user, queue, wallet, or guarantee.

## A trade, not a line of credit
[Kamino JLP market](https://api.kamino.finance/kamino-market/DxXdAyU3kCjnyggvHmY5nAwg5cRbbmdyX3npfDMjjMek/reserves/metrics). [PYUSD](https://api.kamino.finance/reserves/FswUCVjvfAuzHCgPDF95eLKscGsLHyJmD6hzkhq26CLe/stats) showed 9,917.565480 available, 99.10% utilization and 10.36% borrow APY. [USDC](https://api.kamino.finance/reserves/Ga4rZytCpq1unD4DbEJ5bkHeUz9g3oh9AAFEi6vSauXp/stats) showed 1,129,238 available at 5.08%. Variable, not simultaneous locked terms. Ignore displayed nominal dollars when binding orders.
- Hypothetical lender burns enough claims for 8,000 PYUSD and authorizes those proceeds to repay 8,000 PYUSD of a consenting borrower's existing loan. The reserve cash goes down by 8k then up by 8k. Repeat once. $16k less PYUSD supplied and borrowed, no net free PYUSD consumed. No new liquidity created. Requires enough redeemable cash for one pass; at zero it cannot work.
- Borrower borrows the agreed USDC and pays the lender. 16,001 USDC is an illustrative matched price, NOT an offer. USDC reserve cash decreases by that amount. Must fit ONE signed transaction or reject. Test that no route undercuts a better available direct exit for either side. No fees for failed matching; network costs may apply. Both sides must still beat walking away after fees.
- [Reserve config](https://api.kamino.finance/kamino-market/reserves/account-data?markets=DxXdAyU3kCjnyggvHmY5nAwg5cRbbmdyX3npfDMjjMek): inspected token reserves by mint and matching curve bytes at offset 4920, three preceding u64s interpreted per [ReserveFees](https://github.com/Kamino-Finance/klend/blob/master/programs/klend/src/state/reserve.rs); first (origination fee) read zero for both. Not proof of all-in costs. Recheck deployed layout. [Repay](https://github.com/Kamino-Finance/klend/blob/master/programs/klend/src/handlers/handler_repay_obligation_liquidity.rs) and [operations](https://github.com/Kamino-Finance/klend/blob/master/programs/klend/src/lending_market/lending_operations.rs) require token authority and refreshed states. No assumption that a vault share can be directly redeemed this way. Check queue priority, caps, available collateral, refresh/oracle instructions, farms, signatures, transaction size, compute, rounding and realized final balances. No queue jumping. No change to any deployed app.
- Critical demo: same initial simulated state, ordinary 16k redemption fails, both opt in, cross closes, reserve starts and ends with same PYUSD. Remove borrower approval or change cash mid-quote and show full rejection. Paper trading allowed per [brief](https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data/). Do not pitch unverified settlement as live.

## Do not overclaim
[marks.json](marks.json) has 20:14 Istanbul CoinGecko simple/token_price/solana and Jupiter exact-in quotes for 16k of each input. PYUSD sale returned an indicative 15,999.337222 USDC; buying PYUSD with 16,000 USDC quoted 15,997.425885 PYUSD, not enough. Exact-out unavailable on first request. Linear reverse approximation ~16,002.57 USDC, NOT an executable ask. Narrow price improvement alone cannot sustain a marketplace. The value is getting out now. Compare to a standalone borrower refinance plus an independent withdrawal; a co-signed close buys certainty the new liquidity is not taken in between. Do not count the borrower's entire rate improvement as unique value.
CoinGecko marks implied 16,005.99 USDC and 16,012.52 USDT for 16k PYUSD. Neither is a fill. Proposed role: users specify dollar minimum proceeds and maximum replacement debt; intersect CoinGecko exact-mint dollar bounds with two fresh executable routes and Kamino health limits. Require historical cross-price stress (including divergence) to size or veto currency switches. Example at these marks: 16,001 USDC is ~$15,995.02; lender insisting on $16k must reject. No dollar parity, no execution on reference price alone. Without real history-based limits this sponsor story is weak.
## Measurement
Paired Kamino hourly snapshots, 15 Nov 17 UTC inclusive to 15 Dec 17 UTC exclusive. Source: replace /reserves/metrics in market URL with /reserves/{reserve pubkey}/metrics/history?start=2026-11-15T17:00:00Z&end=2026-12-15T17:00:00Z&frequency=hour. For each size X count actualAvailableLiquidity below X; then require at least X/2 free, no PYUSD queue, USDC cash >1.01X, and lower USDC APR even adding 1.01X to USDC totalBorrows. Interpolate each borrowCurve linearly at borrows/supply. No matching, balances, swap rates or onchain execution inferred.
- Size : short hours / screened hours / calendar days with screened hours UTC
- 10k: 25 / 7 / 1; 16k: 75 / 57 / 4; 20k: 107 / 82 / 7; 50k: 351 / 220 / 13.
- 16k: just three contiguous episodes. Of 51 screened hours with six subsequent samples, 49 still short at all six. 50k: six episodes. No queued PYUSD seen at hourly snapshots. Size chosen after seeing conditions. Not independent demand. No named counterparties identified.
## Differentiation & kill test
2,562 cached public README leads screened via ../collision-check/score.py get()[1], not confirmed entrants. Search terms around withdrawal queue, withdraw ticket, fully borrowed, 100% utilization, stuck deposits, debt switch, refinancing, repayment auction, and Kamino within 100 characters of withdraw/utilization/repay. No direct match found; not exhaustive. [Asgard](https://asgard-finance.gitbook.io/asgard-fi/our-products/debt-swap) switches debt. [FirstOut](https://github.com/Sayangenri/firstout) waits for cash. [Fluid/1inch](https://1inch.com/blog/post/how-to-save-100-mln) used borrowers to release blocked lender assets. No claim of inventing that. Difference to test: routine dual-intent cross in which partial withdrawals replenish the same reserve via repayment, both counterparties swap currency risk and the full balance closes without external PYUSD.
Kill if no eligible partners, no safe atomic path, no improvement over ordinary refinance + withdrawal, or the sponsor feed is cosmetic. First proof is a two-wallet simulation with real protocol rules and a like-for-like alternative, not a UI.

</details>
