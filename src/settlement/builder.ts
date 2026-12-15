import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { address as a, createNoopSigner, none, some } from "@solana/kit";
import {
  TOKEN_PROGRAM_ID,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import * as k from "@kamino-finance/klend-sdk/dist/@codegen/klend/instructions/index.js";
import type { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import BN from "bn.js";
import { FARMS, Q } from "./ids";
import { pk } from "./packet";
import {
  addr,
  wallets,
  auth,
  metadataFor,
  systemProgram,
  rent,
  instructionSysvarAccount,
  type MarketConfig,
} from "./addresses";
const writable = (k: string) => ({ address: a(k), role: 1 as const });
const amount = (x: bigint) => ({ liquidityAmount: new BN(x.toString()) });

export type ReserveSnapshot = Record<string, Reserve>;
export function marketInstructions(
  config: MarketConfig,
  snapshot: ReserveSnapshot,
  lender: PublicKey,
  borrower: PublicKey,
  obligationPubkey: PublicKey,
) {
  const { jlp: JLP_MARKET, main: MAIN } = config.markets;
  const { py: PY, us: US, jl: JL, flash: FLASH } = config.reserves;
  const { py: PYUSD, us: USDC, jl: JLP } = config.mints;
  const obligation = addr(obligationPubkey),
    metadata = metadataFor(borrower);
  const owner = createNoopSigner(addr(borrower)),
    supplier = createNoopSigner(addr(lender));
  const lendingMarket = a(JLP_MARKET),
    lendingMarketAuthority = auth(JLP_MARKET),
    farmsProgram = a(FARMS);

  const farmUser = (farm: string) =>
    addr(
      PublicKey.findProgramAddressSync(
        [Buffer.from("user"), pk(farm).toBuffer(), pk(obligation).toBuffer()],
        pk(FARMS),
      )[0],
    );
  const farm = (id: string) =>
    id === systemProgram
      ? {
          reserveFarmState: none<typeof systemProgram>(),
          obligationFarmUserState: none<typeof systemProgram>(),
        }
      : {
          reserveFarmState: some(a(id)),
          obligationFarmUserState: some(farmUser(id)),
        };

  const py = snapshot[PY],
    j = snapshot[JL],
    us = snapshot[US],
    flash = snapshot[FLASH];
  const { lp, lu, lc, bp, bu, bj } = wallets(
    config,
    py.collateral.mintPubkey,
    lender,
    borrower,
  );
  const shared = {
    lendingMarket,
    lendingMarketAuthority,
    instructionSysvarAccount,
    collateralTokenProgram: addr(TOKEN_PROGRAM_ID),
  };
  const direct = {
    ...shared,
    owner: supplier,
    reserve: a(PY),
    reserveLiquidityMint: a(PYUSD),
    reserveLiquiditySupply: py.liquidity.supplyVault,
    reserveCollateralMint: py.collateral.mintPubkey,
    liquidityTokenProgram: py.liquidity.tokenProgram,
  };
  const bridge = {
    userTransferAuthority: supplier,
    lendingMarketAuthority: auth(MAIN),
    lendingMarket: a(MAIN),
    reserve: a(FLASH),
    reserveLiquidityMint: a(PYUSD),
    reserveLiquidityFeeReceiver: flash.liquidity.feeVault,
    referrerTokenState: none<typeof systemProgram>(),
    referrerAccount: none<typeof systemProgram>(),
    sysvarInfo: instructionSysvarAccount,
    tokenProgram: flash.liquidity.tokenProgram,
  };
  return {
    lc,
    lp,
    lu,
    bp,
    bu,
    bj,
    metadata,
    obligation,
    farmUS: farmUser(us.farmDebt),
    farmJL: farmUser(j.farmCollateral),
    empty: k.refreshObligation({ lendingMarket, obligation }),
    init: [
      k.initUserMetadata(
        { userLookupTable: systemProgram },
        {
          owner,
          feePayer: owner,
          userMetadata: metadata,
          referrerUserMetadata: none<typeof systemProgram>(),
          rent,
          systemProgram,
        },
      ),
      k.initObligation(
        { args: { tag: 0, id: 0 } },
        {
          obligationOwner: owner,
          feePayer: owner,
          obligation,
          lendingMarket,
          seed1Account: systemProgram,
          seed2Account: systemProgram,
          ownerUserMetadata: metadata,
          rent,
          systemProgram,
        },
      ),
      ...[j.farmCollateral, us.farmDebt].flatMap((id, mode) =>
        id === systemProgram
          ? []
          : k.initObligationFarmsForReserve(
              { mode },
              {
                payer: owner,
                owner: owner.address,
                obligation,
                lendingMarketAuthority,
                reserve: a(mode ? US : JL),
                reserveFarmState: id,
                obligationFarm: farmUser(id),
                lendingMarket,
                farmsProgram,
                rent,
                systemProgram,
              },
            ),
      ),
    ],
    deposit: (q: bigint) =>
      k.depositReserveLiquidity(amount(q), {
        ...direct,
        userSourceLiquidity: lp,
        userDestinationCollateral: lc,
      }),
    collateral: (q: bigint) =>
      k.depositReserveLiquidityAndObligationCollateralV2(amount(q), {
        depositAccounts: {
          ...shared,
          owner,
          obligation,
          reserve: a(JL),
          reserveLiquidityMint: a(JLP),
          reserveLiquiditySupply: j.liquidity.supplyVault,
          reserveCollateralMint: j.collateral.mintPubkey,
          reserveDestinationDepositCollateral: j.collateral.supplyVault,
          userSourceLiquidity: bj,
          placeholderUserDestinationCollateral: none<typeof systemProgram>(),
          liquidityTokenProgram: j.liquidity.tokenProgram,
        },
        farmsAccounts: farm(j.farmCollateral),
        farmsProgram,
      }),
    refresh: (key: string) =>
      k.refreshReserve({
        reserve: a(key),
        lendingMarket: key === FLASH ? a(MAIN) : lendingMarket,
        pythOracle:
          snapshot[key].config.tokenInfo.pythConfiguration.price ===
          systemProgram
            ? none()
            : some(snapshot[key].config.tokenInfo.pythConfiguration.price),
        switchboardPriceOracle: none<typeof systemProgram>(),
        switchboardTwapOracle: none<typeof systemProgram>(),
        scopePrices:
          snapshot[key].config.tokenInfo.pythConfiguration.price !==
          systemProgram
            ? none()
            : some(snapshot[key].config.tokenInfo.scopeConfiguration.priceFeed),
      }),
    refreshDebt: (...debts: string[]) =>
      k.refreshObligation(
        { lendingMarket, obligation },
        [JL, ...debts].map(writable),
      ),
    borrow: (key: string, u: bigint) => {
      const r = snapshot[key];
      return k.borrowObligationLiquidityV2(
        amount(u),
        {
          borrowAccounts: {
            owner,
            obligation,
            lendingMarket,
            lendingMarketAuthority,
            borrowReserve: a(key),
            borrowReserveLiquidityMint: r.liquidity.mintPubkey,
            reserveSourceLiquidity: r.liquidity.supplyVault,
            borrowReserveLiquidityFeeReceiver: r.liquidity.feeVault,
            userDestinationLiquidity: key === PY ? bp : bu,
            referrerTokenState: none<typeof systemProgram>(),
            tokenProgram: r.liquidity.tokenProgram,
            instructionSysvarAccount,
          },
          farmsAccounts: farm(r.farmDebt),
          farmsProgram,
        },
        [writable(JL)],
      );
    },
    repay: (q: bigint) =>
      k.repayObligationLiquidityV2(
        amount(q),
        {
          repayAccounts: {
            owner: supplier,
            obligation,
            lendingMarket,
            repayReserve: a(PY),
            reserveLiquidityMint: a(PYUSD),
            reserveDestinationLiquidity: py.liquidity.supplyVault,
            userSourceLiquidity: lp,
            tokenProgram: py.liquidity.tokenProgram,
            instructionSysvarAccount,
          },
          farmsAccounts: farm(py.farmDebt),
          lendingMarketAuthority,
          farmsProgram,
        },
        [writable(JL)],
      ),
    redeem: (burn: bigint) =>
      k.redeemReserveCollateral(
        { collateralAmount: new BN(burn.toString()) },
        { ...direct, userSourceCollateral: lc, userDestinationLiquidity: lp },
      ),
    flashBorrow: k.flashBorrowReserveLiquidity(amount(Q), {
      ...bridge,
      reserveSourceLiquidity: flash.liquidity.supplyVault,
      userDestinationLiquidity: lp,
    }),
    flashRepay: k.flashRepayReserveLiquidity(
      { ...amount(Q), borrowInstructionIndex: 1 },
      {
        ...bridge,
        reserveDestinationLiquidity: flash.liquidity.supplyVault,
        userSourceLiquidity: lp,
      },
    ),
    pay: (u: bigint) =>
      createTransferCheckedInstruction(
        pk(bu),
        pk(USDC),
        pk(lu),
        borrower,
        u,
        6,
      ),
  };
}

export function flashSteps(
  i: ReturnType<typeof marketInstructions>,
  reserves: MarketConfig["reserves"],
  burn: bigint,
  debts: string[],
  remaining: string[],
  u: bigint,
) {
  const { py, us, jl } = reserves;
  return [
    i.flashBorrow,
    i.refresh(py),
    ...(debts.includes(us) ? [i.refresh(us)] : []),
    i.refresh(jl),
    i.refreshDebt(...debts),
    i.repay(Q),
    i.redeem(burn),
    i.flashRepay,
    i.refresh(py),
    i.refresh(us),
    i.refresh(jl),
    i.refreshDebt(...remaining),
    i.borrow(us, u),
  ];
}
export const memo = (commitment: string) =>
  new TransactionInstruction({
    programId: pk("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
    keys: [],
    data: Buffer.from(commitment),
  });
