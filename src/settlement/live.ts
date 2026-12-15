import assert from "node:assert/strict";
import {
  type AccountInfo,
  type AddressLookupTableAccount,
  type Connection,
  type PublicKey,
} from "@solana/web3.js";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import {
  keys,
  addr,
  marketFor,
  mintFor,
  tokenProgram,
  type MarketConfig,
} from "./addresses";
import {
  marketInstructions,
  flashSteps,
  memo,
  type ReserveSnapshot,
} from "./builder";
import { pk, big, burnFor, hash, compileV0 } from "./packet";
import { KLEND, Q } from "./ids";

export function klendData(info: AccountInfo<Buffer> | null) {
  assert(info && info.owner.equals(pk(KLEND)), "Missing KLend account");
  return info.data;
}
export function decodeReserves(
  config: MarketConfig,
  infos: (AccountInfo<Buffer> | null)[],
) {
  const snapshot: ReserveSnapshot = {};
  for (const [index, key] of keys.entries()) {
    const r = Reserve.decode(klendData(infos[index]));
    assert.equal(r.lendingMarket, marketFor(config, key));
    assert.equal(r.liquidity.mintPubkey, mintFor(config, key));
    assert.equal(r.liquidity.tokenProgram, addr(tokenProgram(key)));
    assert.equal(r.config.status, 0);
    assert.equal(r.config.emergencyMode, 0);
    snapshot[config.reserves[key]] = r;
  }
  return snapshot;
}
export async function loadReserves(
  c: Connection,
  config: MarketConfig,
  minContextSlot?: number,
) {
  const { context, value } = await c.getMultipleAccountsInfoAndContext(
    keys.map((key) => pk(config.reserves[key])),
    { minContextSlot },
  );
  return { slot: context.slot, snapshot: decodeReserves(config, value) };
}
export async function loadLookup(c: Connection, id: string) {
  const { value, context } = await c.getAddressLookupTable(pk(id));
  assert(
    value && value.isActive() && context.slot > value.state.lastExtendedSlot,
    "LUT unavailable or warming up",
  );
  return value;
}
export const cash = (r: Reserve) => big(r.liquidity.totalAvailableAmount);

export function buildExit(
  config: MarketConfig,
  snapshot: ReserveSnapshot,
  tables: AddressLookupTableAccount[],
  input: {
    lender: PublicKey;
    borrower: PublicKey;
    obligation: PublicKey;
    debts: string[];
    debtPYUSD: bigint;
    u: bigint;
    commitment: string;
    blockhash: string;
  },
) {
  const {
    lender,
    borrower,
    obligation,
    debts,
    debtPYUSD,
    u,
    commitment,
    blockhash,
  } = input;
  assert(!lender.equals(borrower), "Two distinct wallets required");
  const { py, us, flash } = config.reserves;
  assert(debts.includes(py) && debtPYUSD >= Q, "Insufficient PYUSD debt");
  assert(
    cash(snapshot[flash]) >= Q &&
      snapshot[flash].config.fees.flashLoanFeeSf.isZero(),
    "Flash bridge unavailable",
  );
  assert(
    snapshot[us].config.fees.originationFeeSf.isZero() &&
      !snapshot[py].config.blockCtokenUsage,
    "Incompatible reserve configuration",
  );
  assert(u > 0n && cash(snapshot[us]) >= u, "Insufficient USDC liquidity");
  const i = marketInstructions(config, snapshot, lender, borrower, obligation);
  const burn = burnFor(snapshot[py], Q);
  const remaining = debtPYUSD === Q ? debts.filter((key) => key !== py) : debts;
  const steps = flashSteps(i, config.reserves, burn, debts, remaining, u);
  const { tx } = compileV0(lender, blockhash, tables, [
    ...steps,
    memo(commitment),
    i.pay(u),
  ]);
  assert.equal(tx.signatures.length, 2);
  return { tx, burn, messageHash: hash(tx.message.serialize()) };
}
