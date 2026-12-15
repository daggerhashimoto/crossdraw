# Reproduce and audit the proof

## Solana Devnet

The [recorded transaction](https://explorer.solana.com/tx/4f4xdeLUxh81g6DTXF6A6CDkjRDvUGPc4EY4HNuSdscGf6stL55CDH8xyCJJreEsj3GBszMRopsPjHzYM2Zdsjg1?cluster=devnet) finalized at slot **533437191**. The signed packet used **943 bytes**, **360,150 CU** and **10,000 lamports** in network fees. `getTransaction` returned version 0 and `meta.err === null`. The [public fixture](../fixtures/devnet-deployment.json) includes both preparation signatures, participant addresses, the obligation, the blockhash, message digest and all integer balances. The [address table in the README](../README.md#settle-on-solana-devnet) lists all three mints, both markets and the four reserves.

| Balance in whole test tokens | Before · slot 533437186 | After · slot 533437205 | Delta |
| --- | ---: | ---: | ---: |
| devJLP Market devPYUSD cash and vault | 0 | 0 | 0 |
| devMain devPYUSD cash and vault | 1,000,000.10 | 1,000,000.10 | 0 |
| devMain fee vault | 0 | 0 | 0 |
| Borrower devJLP collateral | 2,000 | 2,000 | 0 |
| Borrower devPYUSD debt | 16,000 | 0 | −16,000 |
| Borrower devUSDC debt | 0 | 15,968.856646 | +15,968.856646 |
| Lender direct c-devPYUSD | 16,000 | 0 | −16,000 |
| Lender devUSDC | 0 | 15,968.856646 | +15,968.856646 |
| devJLP Market devUSDC cash and vault | 968,062.386708 | 952,093.530062 | −15,968.856646 |

### Live deployment and control

Run `pnpm devnet:setup` and `pnpm devnet:prove` with a funded Devnet authority as described in the [walkthrough](../README.md#reproduce-with-the-deployment-authority). Both check Solana Devnet genesis and the executable KLend and Farms programs. The setup script uses the deployed `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` to initialize and configure markets `3WetwjiULcThSv7XCu8krczaBYR6rh9hCsEFCo8PKSSP` and `GAh1yJdNDzSRRg2KAeFZaa3tyLHU8A2Wsu3g52VkzQ7v`. It preserves the zero-rate curve, zero origination and flash fees, enables direct cTokens, sets devJLP to 84% LTV and 85% liquidation threshold and waits for the 36-address LUT `6TEgaeBSXM5RZJRZEwPuuX5rJZTDg2uMvNUZYcPYfjrF` to activate. These reserves have no farms.

Devnet KLend reads Pyth PriceUpdateV2. The PYUSD push account was about 148 days stale during setup. Both test stables use the USDC proxy `Dpw1EAVrSB1ibxiDQyTAW6Zip3J4Btk2x4SgApQCeFbX` with 86,400 seconds maximum age. Test collateral uses SOL `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` with 3,600 seconds maximum age. These deliberately loose Devnet settings apply only to the test markets. Mainnet Scope accounts and pinned LiteSVM price checks are unchanged. The amounts illustrate the recorded CoinGecko fill and imply no market value for test mints.

The CLI uses fresh in-memory participants. A direct deposit creates the lender claim. A collateralized borrow drains all available devPYUSD including any initial reserve seed. At 100% utilization the signed ordinary redemption simulation returned KLend **6008 InsufficientLiquidity** at instruction 2, slot 533437185. No failing control was broadcast. The borrower retains their setup proceeds untouched throughout settlement.

The shared builder compiles a compute limit, flash borrow at index 1, reserve and obligation refreshes, V2 repayment, one redemption, flash repay referencing index 1, refreshes of the remaining position, V2 devUSDC borrow, memo and checked payment. Both sign and the script simulates before sending. It compares the confirmed wire bytes to the signed transaction, checks one execution of each economic leg and compares transaction-local token balances with the before and after vault reads. Obligation debt is checked in 2^60 fixed point with no fractional rounding. Independent account snapshots can include other users' activity. Run a single trial at a time.

### Wallet Standard

With `pnpm dev` running, `pnpm devnet:smoke` uses two independent Playwright profiles and disposable Wallet Standard test providers. Node holds the signing keys. The browser exercises the faucet and wallet APIs against live Devnet. [This separate browser settlement](https://explorer.solana.com/tx/4Z2SPTBwgUzWHrhSevLCRhk1MfuidCy77i2WQkUs1ipSztxWepZLXJhFmSVwhA3fNT5LdsmCgT3xk89hg5dpvS2L?cluster=devnet) used 943 bytes and 366,652 CU at slot 533437799. Third-party extension prompts can vary.

The UTF-8 intent binds the lender, deployment, amounts, zero fee, nonce and deadline. Its SHA-256 is the memo. Only the borrower acceptance creates a blockhash-bound settlement. The lender checks the borrower signature, message hash, memo, lookup table and payment. The server merges only valid signatures for the unchanged message and discards expired packets by block height. The deployment authority co-signs fixed test mint preparation only. Neither settlement signer is delegated to it. `pnpm test` reconstructs the CLI message and verifies the recorded fee-payer signature offline. Public Devnet RPC history can expire.

## Local LiteSVM

Run `pnpm --silent prove > receipt.json` outside a live wallet environment. The JSON is deterministic. The network is needed for dependency installation and optional capture commands only. On some platforms SPL Token's optional bigint-buffer binding prints a warning to stderr and uses JavaScript. LiteSVM itself uses the native Node addon.

## Provenance

| Input | Source and clock |
| --- | --- |
| [56 accounts](../fixtures/mainnet-snapshot.json) | One finalized getMultipleAccounts call at api.mainnet-beta.solana.com, slot 481894479, chain clock 2026-12-15 17:43:31 UTC |
| [KLend](../fixtures/klend.so) | solana-rpc.publicnode.com, ProgramData slot 481894472, deployed at 478596751 |
| [Farms](../fixtures/farms.so) | Same RPC, ProgramData slot 481894476, deployed at 444035168 |
| [Kamino](../fixtures/kamino-markets-snapshot.json) | 52 markets, 2026-12-15 17:50:22 UTC. Sequential HTTP observations can differ from the RPC state |
| [CoinGecko and GeckoTerminal](../fixtures/coingecko-snapshot.json) | Proof clock 2026-12-15 18:01:17 UTC. Each asset has its own observed, updated, traded and sources fields. Additional radar observations span both sides of the proof clock |
| [Jupiter](../fixtures/jupiter.json) | swap/v1/quote, context slot 481899384, two exact-in responses with zero slippage tolerance |
| [Research marks](../marks.json) | Earlier illustration only. Its 16,000 USDC exact-in route did not buy enough PYUSD |

The binaries are the complete 10,485,715-byte payloads after the upgradeable loader's 45-byte header, including allocation padding. Each ELF is checked at load. The snapshot digest covers the compact JSON before appending sha256. A scenario digest additionally commits to the snapshot hash and ordered addresses, owners, lamports and data digests of the captured accounts, obligation, two farm users and participant token accounts. Fee-payer SOL is checked separately. Uses the SDK layout and instructions pinned in the lockfile. Public program code remains subject to its authors' terms.

| SHA-256 | Digest |
| --- | --- |
| Accounts and program metadata | `7d65ec3c34eaf320fe6825d253afbefe22ac8d5216710fe9d406a65307e945b9` |
| KLend | `c235324633af2f4e0eced4cc7cbe557716df61150de7625673b37c90b582981f` |
| Farms | `67c4a989342024efedf6181c1d91cf6aac2bb2bcd17f43b8848c9f3d8ba21011` |
| Dry start | `9ac6552d58bd42df05d2300ff23d26887fa012f40afa9619f991354234e30949` |
| Seeded start | `ac9268f77930fa1b09d07a6f5d37efcbc44f5d77156a31b1ac5e8ec70e127efa` |

## What is synthetic

Two public, deterministic test identities receive local SOL for rent and fees. The [fixture](../src/settlement/fixture.ts) creates real token accounts and seeds just the initial 16,100 PYUSD and 20,000 JLP token amounts. This is an isolated genesis endowment without minting authority or a matching global mint-supply change. Never fund these identities. No user secret, existing wallet position or privileged protocol signer is used.

KLend initializes metadata and a vanilla obligation, and Farms initializes JLP collateral and USDC debt users. The lender deposits through KLend for direct SPL cPYUSD. The borrower deposits JLP and borrows PYUSD through V2. Borrow proceeds and any deposit dust move to a nonparticipant system-owned-address ATA. Both users have zero spendable stables at freeze. Supply locked in an obligation would need withdraw-and-redeem. Vault shares and those supply obligations are excluded.

The raw RPC free amount was 9,926.286212 PYUSD. Borrowing after deposit targets either zero or 9,917.000000. Resulting PYUSD debt is 26,026.286211 or 16,109.286211. The seeded case starts at 99.12% after adding supply and ends at 99.10%. The dry case rounds to 100.00%. Utilization can fractionally exceed one when the denominator excludes accrued fees. The USDC vault starts 101.000077 USDC above KLend's accounting balance. We track both and require their deltas to agree.

## Atomic execution

1. Recreate the starting state, including the recorded clock, real lookup tables and both Scope price accounts. Check owners, mints, external reserve, queues, status, freshness, active claim, borrow limits, withdrawal caps, headroom, zero origination fee, zero bridge fee and the frozen digest.
2. Compute budget at instruction 0, then top-level Main Market PYUSD flash borrow at index 1. Refresh JLP Market PYUSD and JLP, then the obligation. Lender repays the borrower's debt. Direct redemption restores the lender's Token-2022 PYUSD. Flash repay references index 1.
3. In the fallback, replace the bridge section with two exact 8k redeem, refresh and repay passes. The empty-reserve control submits the full signed loop and requires genuine KLend error 6008 on the first redemption.
4. Refresh PYUSD, USDC, JLP and the remaining obligation. Borrow USDC via V2 with Farms. A memo commits to the starting state, amount, method and intent. The shared request additionally binds UUID, expiration, case, inputs, quote time and bounds. The final checked SPL transfer pays the lender.
5. Rebuild the canonical v0 message, verify the digest and current blockhash, simulate with signatures, then send locally. The explicit rollback control alone sends an expected failed simulation. It requests one extra micro-USDC in the final transfer. Require its instruction index, insufficient funds, prior successful farm refresh, raw account fingerprint equality and all economic fields unchanged. The payer spends 10,000 lamports for two signatures.
6. Read post-state from accounts. A borrow marks cached valuation stale, so recompute factor as unhealthy borrow value divided by factor-adjusted outstanding debt at same-slot KLend prices. Margin uses the stricter allowed borrow value. Each fixture debt is integral at this slot. Reject fractional drift. Compare all state fields against an explicit delta allowlist.

KLend fixed-point scale is 2^60. Subtract accrued protocol and referral fees from available plus borrowed liquidity. Burn ceil(Q × cToken supply / net liquidity) and require the reverse floor to equal Q. The observed burns are 14,074,545,444 in one pass or 7,037,272,722 twice. The fixture retains 87,965,908 cPYUSD. Settlement residue is zero. Only the frozen conversion is supported. An unrepresentable target fails closed.

The proof measures packet size including both signatures, lookup references, budget and memo. No split settlement, arbitrary instruction endpoint, signer bypass or patched success state. The memo binds intent but cannot enforce state-dependent limits. A production release requires audited in-transaction guards, a trusted signer UX, exact current fees and price sources, oracle and account freshness, replay protection, competitive executable quotes and separate operational review.

## Refreshing evidence

Capture commands write fixtures. Use a disposable branch or copy for fresh research. New snapshots change prices and may fail protocol gates. Review changes to scenario hashes and regression expectations independently.

- `pnpm capture:chain` fetches ProgramData and discovers accounts on PublicNode. Solana's public RPC serves the single 56-account batch because PublicNode limits batch size.
- `pnpm capture:markets` fetches the market registry, metrics, reserve statistics and raw reserve configuration.
- `pnpm capture:prices` collects proof assets, Jupiter quotes, then the radar universe. `--resume` continues missing assets after an interrupted capture. `pnpm exec tsx scripts/capture-venue.ts` re-quotes Jupiter alone. Unsynchronized refreshes can trigger expiry.
- `pnpm exec playwright install chromium --only-shell` and `pnpm smoke --capture` against `pnpm dev` exercise both browser contexts and refresh the screenshots in `docs/screenshots/`.
