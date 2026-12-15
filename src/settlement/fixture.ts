import assert from "node:assert/strict";
import { address, lamports } from "@solana/kit";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import {
  ata,
  bj,
  lp,
  bp,
  borrower,
  lender,
  instructions,
  tokenProgramFor,
} from "./instructions";
import { FLASH, PY, JL, US, USDC, JLP, PYUSD } from "./ids";
import { load, pk, send, balance, reserve } from "./vm";

export type Case = "dry" | "seeded";
export const free = { dry: 0n, seeded: 9_917_000_000n };
export function provision(mode: Case, closeDebt = false) {
  const vm = load();
  const i = instructions(vm);
  const sink = PublicKey.default;
  for (const wallet of [lender, borrower])
    vm.airdrop(address(wallet.publicKey.toBase58()), lamports(10_000_000_000n));
  const c = reserve(vm, PY).collateral.mintPubkey;
  for (const [key, mints] of [
    [lender.publicKey, [PYUSD, USDC, c]],
    [borrower.publicKey, [PYUSD, USDC, JLP]],
    [sink, [PYUSD]],
  ] as const) {
    send(
      vm,
      lender,
      mints.map((m) =>
        createAssociatedTokenAccountInstruction(
          lender.publicKey,
          pk(ata(m, key)),
          key,
          pk(m),
          tokenProgramFor(m),
        ),
      ),
    );
  }
  send(vm, borrower, i.init);
  // Only the genesis JLP and PYUSD endowments are synthetic. No writes to
  // reserves, obligations, farms, oracles, vaults, mint supply or cTokens.
  function endow(key: string, q: bigint) {
    const account = vm.getAccount(address(key));
    assert(account.exists);
    const data = Buffer.from(account.data);
    data.writeBigUInt64LE(q, 64);
    vm.setAccount({ ...account, data });
  }
  const deposit = 16_100_000_000n,
    collateral = 20_000_000_000n;
  endow(lp, deposit);
  endow(bj, collateral);
  send(vm, lender, [i.refresh(PY), i.deposit(deposit)]);
  send(vm, borrower, [i.refresh(JL), i.empty, i.collateral(collateral)]);
  const debt = closeDebt
    ? 16_000_000_000n
    : balance(vm, reserve(vm, PY).liquidity.supplyVault) - free[mode];
  send(vm, borrower, [
    i.refresh(JL),
    i.refresh(PY),
    i.refreshDebt(),
    i.borrow(PY, debt),
  ]);
  for (const [key, wallet] of [
    [lp, lender],
    [bp, borrower],
  ] as const) {
    const q = balance(vm, key);
    if (q)
      send(vm, wallet, [
        createTransferCheckedInstruction(
          pk(key),
          pk(PYUSD),
          pk(ata(PYUSD, sink)),
          wallet.publicKey,
          q,
          6,
          [],
          tokenProgramFor(PYUSD),
        ),
      ]);
  }
  send(vm, borrower, [
    i.refresh(JL),
    i.refresh(PY),
    i.refresh(US),
    i.refresh(FLASH),
    i.refreshDebt(PY),
  ]);
  return vm;
}
