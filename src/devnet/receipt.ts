import { U } from "./intent";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { KLEND, Q } from "../settlement/ids";
import { addr } from "../settlement/addresses";
import { assemble, observe, m } from "./market";

type Packet = Awaited<ReturnType<typeof assemble>>;
type State = Packet["before"]["state"];
function strings(state: State) {
  return Object.fromEntries(
    Object.entries(state).map(([k, v]) => [k, String(v)]),
  );
}
export async function receipt(
  c: Connection,
  signature: string,
  packet: Packet,
) {
  const { tx, before, burn, messageHash } = packet;
  const [lender, borrower] = tx.message.staticAccountKeys;
  const read = () =>
    c.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
  let confirmed = await read();
  for (let i = 0; !confirmed && i < 15; i++) {
    await sleep(700);
    confirmed = await read();
  }
  assert(confirmed?.meta, "Transaction unavailable · " + signature);
  assert.equal(confirmed.meta.err, null);
  assert.equal(confirmed.version, 0);
  const landed = new VersionedTransaction(
    confirmed.transaction.message,
    confirmed.transaction.signatures.map((s) => bs58.decode(s)),
  );
  assert.equal(confirmed.transaction.signatures[0], signature);
  assert.deepEqual(
    landed.serialize(),
    tx.serialize(),
    "Unexpected confirmed transaction",
  );
  const txBytes = landed.serialize().length,
    computeUnits = confirmed.meta.computeUnitsConsumed;
  assert(txBytes <= 1232 && computeUnits && computeUnits <= 1400000);
  const logs = confirmed.meta.logMessages;
  assert(logs && logs.includes("Program " + KLEND + " success"));
  for (const name of [
    "FlashBorrowReserveLiquidity",
    "RepayObligationLiquidityV2",
    "RedeemReserveCollateral",
    "FlashRepayReserveLiquidity",
    "BorrowObligationLiquidityV2",
  ]) {
    assert.equal(
      logs.filter((line) => line === "Program log: Instruction: " + name)
        .length,
      1,
      name,
    );
  }
  const after = await observe(c, lender, borrower, confirmed.slot);
  const pre = before.state,
    post = after.state,
    delta = { ...pre };
  const expected: Partial<State> = {
    cPYUSD: -burn,
    debtPYUSD: -Q,
    debtUSDC: U,
    cashUSDC: -U,
    vaultUS: -U,
    lenderUSDC: U,
  };
  for (const key of Object.keys(pre) as (keyof State)[]) {
    delta[key] = post[key] - pre[key];
    assert.equal(delta[key], expected[key] ?? 0n, key);
  }
  assert.equal(pre.cashPYUSD, 0n);
  assert.equal(post.cashPYUSD, 0n);
  assert.equal(pre.vaultPY, 0n);
  assert(pre.collateralJLP > 0n);
  // Cross-check the cash invariant against transaction-local balances too.
  const keys = landed.message.getAccountKeys({
    accountKeysFromLookups: confirmed.meta.loadedAddresses,
  });
  const vaultBalance = (
    records: typeof confirmed.meta.preTokenBalances,
    vault: string,
  ) =>
    records?.find((t) => keys.get(t.accountIndex)?.toBase58() === vault)
      ?.uiTokenAmount.amount;
  for (const [reserve, key] of [
    [m.reserves.py, "vaultPY"],
    [m.reserves.flash, "vaultMain"],
    [m.reserves.us, "vaultUS"],
  ] as const) {
    const vault = before.snapshot[reserve].liquidity.supplyVault;
    assert.equal(
      vaultBalance(confirmed.meta.preTokenBalances, vault),
      String(pre[key]),
      vault,
    );
    assert.equal(
      vaultBalance(confirmed.meta.postTokenBalances, vault),
      String(post[key]),
      vault,
    );
  }
  return {
    signature,
    explorer: "https://explorer.solana.com/tx/" + signature + "?cluster=devnet",
    slot: confirmed.slot,
    txBytes,
    computeUnits,
    messageHash,
    blockhash: landed.message.recentBlockhash,
    lender: addr(lender),
    borrower: addr(borrower),
    obligation: addr(before.obligation),
    preSlot: before.slot,
    postSlot: after.slot,
    pre: strings(pre),
    post: strings(post),
    delta: strings(delta),
  };
}
