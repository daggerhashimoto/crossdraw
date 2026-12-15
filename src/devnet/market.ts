import assert from "node:assert/strict";
import type { Connection, PublicKey, AccountInfo } from "@solana/web3.js";
import { Obligation } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Obligation.js";
import { keys, addr, wallets, obligationFor } from "../settlement/addresses";
import type { ReserveSnapshot } from "../settlement/builder";
import { pk, big, SF, totalSf } from "../settlement/packet";
import {
  cash,
  klendData,
  loadReserves,
  decodeReserves,
  loadLookup,
  buildExit,
} from "../settlement/live";
import { lookupAddresses, oracleFor, vaults } from "./addresses";
import { simulate } from "./rpc";
import { U } from "./intent";
import deployment from "../../fixtures/devnet-deployment.json";

export const m = deployment;
const { py, us, jl, flash } = m.reserves;
function validate(snapshot: ReserveSnapshot) {
  for (const key of keys) {
    const r = snapshot[m.reserves[key]];
    assert.equal(r.config.tokenInfo.pythConfiguration.price, oracleFor(key));
    assert.equal(r.config.blockCtokenUsage, 0);
    assert(
      r.config.fees.originationFeeSf.isZero() &&
        r.config.borrowRateCurve.points.every((p) => !p.borrowRateBps) &&
        !r.config.hostFixedInterestRateBps,
      "Expected zero-fee, flat-rate test reserve",
    );
  }
  assert(
    snapshot[flash].config.fees.flashLoanFeeSf.isZero(),
    "Flash fee changed",
  );
  assert.equal(snapshot[jl].config.loanToValuePct, 84);
  assert.equal(snapshot[jl].config.liquidationThresholdPct, 85);
}

export async function reserves(c: Connection) {
  const result = await loadReserves(c, m);
  validate(result.snapshot);
  return result;
}
const expectedLookup = lookupAddresses(m);
export async function loadTable(c: Connection) {
  const table = await loadLookup(c, m.lut);
  assert(
    expectedLookup.every(
      (id, index) => table.state.addresses[index]?.toBase58() === id,
    ),
    "Unexpected Devnet lookup table",
  );
  return table;
}
export function telemetry(snapshot: ReserveSnapshot) {
  const r = snapshot[py];
  return {
    available: cash(r).toString(),
    utilization: Number(big(r.liquidity.borrowedAmountSf)) / Number(totalSf(r)),
    capacity: cash(snapshot[flash]).toString(),
    flashFeeSf: snapshot[flash].config.fees.flashLoanFeeSf.toString(),
  };
}
export function position(
  info: AccountInfo<Buffer> | null,
  borrower: PublicKey,
) {
  const o = Obligation.decode(klendData(info));
  assert.equal(o.owner, addr(borrower));
  assert.equal(o.lendingMarket, m.markets.jlp);
  const deposits = o.deposits.filter((d) => !d.depositedAmount.isZero());
  assert(
    deposits.every((d) => d.depositReserve === jl),
    "Unsupported collateral",
  );
  const borrows = o.borrows.filter((b) => !b.borrowedAmountSf.isZero());
  const debts = borrows.map((b) => b.borrowReserve);
  assert(
    debts.every((id) => id === py || id === us),
    "Unsupported debt",
  );
  const debt = (key: string) => {
    const leg = borrows.find((b) => b.borrowReserve === key);
    const sf = leg ? big(leg.borrowedAmountSf) : 0n;
    assert.equal(sf % SF, 0n, "Fractional test debt");
    return sf / SF;
  };
  return {
    debts,
    collateralJLP: deposits.length ? big(deposits[0].depositedAmount) : 0n,
    debtPYUSD: debt(py),
    debtUSDC: debt(us),
  };
}

// One RPC bank for the reserve accounting, token balances and obligation.
export async function observe(
  c: Connection,
  lender: PublicKey,
  borrower: PublicKey,
  minContextSlot?: number,
) {
  const obligation = pk(obligationFor(m.markets.jlp, borrower));
  const v = vaults(py),
    bridge = vaults(flash);
  const i = wallets(m, v.reserveCollateralMint, lender, borrower);
  const tokens = {
    lenderPYUSD: i.lp,
    lenderUSDC: i.lu,
    cPYUSD: i.lc,
    borrowerPYUSD: i.bp,
    borrowerUSDC: i.bu,
    vaultPY: v.reserveLiquiditySupply,
    vaultUS: vaults(us).reserveLiquiditySupply,
    vaultMain: bridge.reserveLiquiditySupply,
    feesMain: bridge.feeReceiver,
    collateralVault: vaults(jl).reserveCollateralSupply,
  };
  const ids = [
    ...keys.map((key) => m.reserves[key]),
    addr(obligation),
    ...Object.values(tokens),
  ];
  const { context, value } = await c.getMultipleAccountsInfoAndContext(
    ids.map(pk),
    { minContextSlot },
  );
  const snapshot = decodeReserves(m, value);
  validate(snapshot);
  const { debts, ...balances } = position(value[keys.length], borrower);
  const amounts = Object.fromEntries(
    Object.keys(tokens).map((key, index) => {
      const account = value[keys.length + 1 + index];
      assert(account, "Missing " + key + " · prepare positions first");
      return [key, account.data.readBigUInt64LE(64)];
    }),
  ) as Record<keyof typeof tokens, bigint>;
  const state = {
    ...amounts,
    ...balances,
    cashPYUSD: cash(snapshot[py]),
    cashUSDC: cash(snapshot[us]),
    cashMain: cash(snapshot[flash]),
  };
  return { slot: context.slot, state, debts, snapshot, obligation };
}

export async function assemble(
  c: Connection,
  lender: PublicKey,
  borrower: PublicKey,
  commitment: string,
) {
  const [before, table] = await Promise.all([
    observe(c, lender, borrower),
    loadTable(c),
  ]);
  const lifetime = await c.getLatestBlockhash({ minContextSlot: before.slot });
  assert(
    before.state.cashPYUSD === 0n && before.state.vaultPY === 0n,
    "Drain the test reserve first",
  );
  const packet = buildExit(m, before.snapshot, [table], {
    lender,
    borrower,
    obligation: before.obligation,
    debts: before.debts,
    debtPYUSD: before.state.debtPYUSD,
    u: U,
    commitment,
    blockhash: lifetime.blockhash,
  });
  assert(before.state.cPYUSD >= packet.burn, "Lender needs direct c-devPYUSD");
  await simulate(c, packet.tx, false);
  return { ...packet, before, lifetime };
}
