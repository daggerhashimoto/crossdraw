import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  AddressLookupTableProgram,
} from "@solana/web3.js";
import { address as a, createNoopSigner, none, some } from "@solana/kit";
import {
  createInitializeMint2Instruction,
  createAssociatedTokenAccountIdempotentInstruction as createAta,
  createMintToCheckedInstruction as mintTo,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  getMint,
} from "@solana/spl-token";
import * as k from "@kamino-finance/klend-sdk/dist/@codegen/klend/instructions/index.js";
import * as mode from "@kamino-finance/klend-sdk/dist/@codegen/klend/types/UpdateConfigMode.js";
import { UpdateName } from "@kamino-finance/klend-sdk/dist/@codegen/klend/types/UpdateLendingMarketMode.js";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import { LendingMarket } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/LendingMarket.js";
import BN from "bn.js";
import { KLEND } from "../src/settlement/ids";
import { pk, big, type Ix } from "../src/settlement/packet";
import {
  addr,
  ata,
  auth,
  pda,
  keys,
  systemProgram,
  rent,
  instructionSysvarAccount,
  tokenProgram,
  marketFor,
  mintFor,
  type ReserveName,
  type MarketConfig,
} from "../src/settlement/addresses";
import { oracleFor, lookupAddresses, vaults } from "../src/devnet/addresses";
import { devnet, authority, send } from "../src/devnet/rpc";

const c = await devnet();
const owner = authority();
assert(owner, "Set DEVNET_AUTHORITY_KEYPAIR to a local keypair path");
const payer = owner.publicKey,
  signer = createNoopSigner(addr(payer));
const file = "fixtures/devnet-deployment.json";
const m: MarketConfig & {
  cluster: string;
  program: string;
  authority: string;
  lut: string;
  oracles: Record<string, string>;
} = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {
      cluster: "devnet",
      program: KLEND,
      authority: addr(payer),
      mints: {},
      markets: {},
      reserves: {},
      oracles: Object.fromEntries(keys.map((key) => [key, oracleFor(key)])),
    };
assert.equal(m.cluster, "devnet");
assert.equal(m.program, KLEND);
assert.equal(m.authority, addr(payer), "Unexpected deployment authority");
const save = () => {
  writeFileSync(file + ".tmp", JSON.stringify(m, null, 2) + "\n");
  renameSync(file + ".tmp", file);
};
async function create(
  space: number,
  programId: PublicKey,
  init: (id: ReturnType<typeof addr>) => Ix[],
) {
  const account = Keypair.generate(),
    id = addr(account.publicKey);
  const ix = SystemProgram.createAccount({
    fromPubkey: payer,
    newAccountPubkey: account.publicKey,
    space,
    lamports: await c.getMinimumBalanceForRentExemption(space),
    programId,
  });
  await send(c, owner!, [ix, ...init(id)], [account]);
  console.log("Created", id);
  return id;
}
const label = (s: string, len = 32) => {
  const b = Buffer.alloc(len);
  b.write(s);
  return [...b];
};
for (const key of ["py", "us", "jl"] as const) {
  const program = tokenProgram(key);
  if (!m.mints[key]) {
    m.mints[key] = await create(MINT_SIZE, program, (id) => [
      createInitializeMint2Instruction(pk(id), 6, payer, null, program),
    ]);
    save();
  }
  const mint = await getMint(c, pk(m.mints[key]), "confirmed", program);
  assert(mint.decimals === 6 && mint.mintAuthority?.equals(payer));
}
for (const key of ["jlp", "main"] as const) {
  const name = key === "jlp" ? "devJLP Market" : "devMain Market";
  if (!m.markets[key]) {
    m.markets[key] = await create(
      8 + LendingMarket.layout.span,
      pk(KLEND),
      (lendingMarket) => [
        k.initLendingMarket(
          { quoteCurrency: label("USD") },
          {
            lendingMarketOwner: signer,
            lendingMarket,
            lendingMarketAuthority: auth(lendingMarket),
            systemProgram,
            rent,
            instructionSysvarAccount,
          },
        ),
        k.updateLendingMarket(
          { mode: new BN(UpdateName.discriminator), value: label(name, 72) },
          { signer, lendingMarket, instructionSysvarAccount },
        ),
      ],
    );
    save();
  }
  const info = await c.getAccountInfo(pk(m.markets[key]));
  assert(info && info.owner.equals(pk(KLEND)));
  const market = LendingMarket.decode(info.data);
  assert.equal(market.lendingMarketOwner, addr(payer));
  assert.equal(Buffer.from(market.name).toString().replace(/\0+$/, ""), name);
}
async function initReserve(key: ReserveName) {
  const lendingMarket = a(marketFor(m, key)),
    mint = a(mintFor(m, key)),
    program = tokenProgram(key),
    source = ata(mint, payer, program);
  return create(8 + Reserve.layout.span, pk(KLEND), (reserve) => {
    return [
      createAta(payer, pk(source), payer, pk(mint), program),
      mintTo(pk(mint), pk(source), payer, 1_000_000n, 6, [], program),
      k.initReserve({
        signer,
        lendingMarket,
        lendingMarketAuthority: auth(lendingMarket),
        reserve,
        reserveLiquidityMint: mint,
        ...vaults(reserve),
        initialLiquiditySource: source,
        rent,
        liquidityTokenProgram: addr(program),
        collateralTokenProgram: addr(TOKEN_PROGRAM_ID),
        systemProgram,
        instructionSysvarAccount,
      }),
    ];
  });
}
async function load(key: ReserveName) {
  const info = await c.getAccountInfo(pk(m.reserves[key]));
  assert(info && info.owner.equals(pk(KLEND)));
  const r = Reserve.decode(info.data);
  assert.equal(r.lendingMarket, marketFor(m, key));
  assert.equal(r.liquidity.mintPubkey, mintFor(m, key));
  return r;
}
for (const key of keys) {
  if (!m.reserves[key]) {
    m.reserves[key] = await initReserve(key);
    save();
  }
  await configure(key);
}

function u64(n: number) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
}
async function configure(key: ReserveName) {
  const lendingMarket = a(marketFor(m, key)),
    reserve = a(m.reserves[key]);
  const update = (
    mode: Parameters<typeof k.updateReserveConfig>[0]["mode"],
    value: Uint8Array,
    skipConfigIntegrityValidation = true,
  ) =>
    k.updateReserveConfig(
      { mode, value, skipConfigIntegrityValidation },
      {
        signer,
        globalConfig: pda(Buffer.from("global_config")),
        lendingMarket,
        reserve,
        instructionSysvarAccount,
      },
    );
  const name = {
    py: "devPYUSD",
    us: "devUSDC",
    jl: "devJLP",
    flash: "devPYUSD",
  }[key];
  const r = await load(key);
  // KLend initializes the fee fields and flat interest curve to zero.
  assert(
    r.config.fees.originationFeeSf.isZero() &&
      r.config.fees.flashLoanFeeSf.isZero() &&
      !r.config.blockCtokenUsage,
  );
  if (r.config.depositLimit.isZero()) {
    const limit = u64(1_000_000_000_000_000);
    const steps = [
      update(new mode.UpdateTokenInfoName(), Buffer.from(label(name))),
      update(new mode.UpdatePythPrice(), pk(oracleFor(key)).toBuffer()),
      update(
        new mode.UpdateTokenInfoPriceMaxAge(),
        u64(key === "jl" ? 3600 : 86400),
      ),
      update(new mode.UpdateBorrowFactor(), u64(100)),
      ...(key === "jl"
        ? [
            update(new mode.UpdateLoanToValuePct(), Buffer.from([84])),
            update(new mode.UpdateLiquidationThresholdPct(), Buffer.from([85])),
          ]
        : []),
      update(new mode.UpdateReserveStatus(), Buffer.from([0]), false),
      update(new mode.UpdateDepositLimit(), limit, false),
      ...(key === "py" || key === "us"
        ? [
            update(new mode.UpdateBorrowLimit(), limit, false),
            update(
              new mode.UpdateBorrowLimitOutsideElevationGroup(),
              limit,
              false,
            ),
          ]
        : []),
    ];
    await send(c, owner!, steps);
  }
  const exposed = await load(key);
  assert.equal(exposed.config.status, 0);
  assert.equal(
    exposed.config.tokenInfo.pythConfiguration.price,
    oracleFor(key),
  );
  assert.equal(
    exposed.config.tokenInfo.maxAgePriceSeconds.toNumber(),
    key === "jl" ? 3600 : 86400,
  );
  if (key === "jl") {
    assert.equal(exposed.config.loanToValuePct, 84);
    assert.equal(exposed.config.liquidationThresholdPct, 85);
  }
  const refresh = k.refreshReserve({
    lendingMarket,
    reserve,
    pythOracle: some(a(oracleFor(key))),
    scopePrices: none(),
    switchboardPriceOracle: none(),
    switchboardTwapOracle: none(),
  });
  const amount = 1_000_000_000_000n;
  if (
    (key === "flash" || key === "us") &&
    big(exposed.liquidity.totalAvailableAmount) < amount / 2n
  ) {
    const mint = a(mintFor(m, key)),
      program = tokenProgram(key),
      source = ata(mint, payer, program);
    const collateral = exposed.collateral.mintPubkey,
      destination = ata(collateral, payer);
    await send(c, owner!, [
      createAta(payer, pk(destination), payer, pk(collateral)),
      mintTo(pk(mint), pk(source), payer, amount, 6, [], program),
      refresh,
      k.depositReserveLiquidity(
        { liquidityAmount: new BN(amount.toString()) },
        {
          owner: signer,
          lendingMarket,
          lendingMarketAuthority: auth(lendingMarket),
          reserve,
          reserveLiquidityMint: mint,
          reserveLiquiditySupply: exposed.liquidity.supplyVault,
          reserveCollateralMint: collateral,
          userSourceLiquidity: source,
          userDestinationCollateral: destination,
          collateralTokenProgram: addr(TOKEN_PROGRAM_ID),
          liquidityTokenProgram: addr(program),
          instructionSysvarAccount,
        },
      ),
    ]);
  } else if (exposed.liquidity.marketPriceSf.isZero())
    await send(c, owner!, [refresh]);
  const current = await load(key);
  console.log(
    name,
    key,
    "cash",
    current.liquidity.totalAvailableAmount.toString(),
    "price",
    Number(current.liquidity.marketPriceSf.toString()) / 2 ** 60,
  );
  assert(!current.liquidity.marketPriceSf.isZero(), "No Pyth price");
}

const addresses = lookupAddresses(m);
if (!m.lut) {
  const hashes = await c.getAccountInfo(
    pk("SysvarS1otHashes111111111111111111111111111"),
  );
  assert(hashes);
  const [ix, table] = AddressLookupTableProgram.createLookupTable({
    authority: payer,
    payer,
    recentSlot: Number(hashes.data.readBigUInt64LE(8)),
  });
  await send(c, owner, [ix]);
  m.lut = addr(table);
  save();
}
const lookupTable = pk(m.lut);
async function table() {
  const { value } = await c.getAddressLookupTable(lookupTable);
  assert(
    value && value.isActive() && value.state.authority?.equals(payer),
    "Inactive or unexpected LUT",
  );
  return value.state;
}
const existing = (await table()).addresses.map(addr);
const missing = addresses.map(a).filter((id) => !existing.includes(id));
while (missing.length)
  await send(c, owner, [
    AddressLookupTableProgram.extendLookupTable({
      authority: payer,
      payer,
      lookupTable,
      addresses: missing.splice(0, 20).map(pk),
    }),
  ]);
const ready = await table();
while ((await c.getSlot()) <= ready.lastExtendedSlot) await sleep(450);
assert(addresses.every((id, i) => ready.addresses[i].equals(pk(id))));
console.log("Active Devnet LUT", m.lut, ready.addresses.length, "addresses");
