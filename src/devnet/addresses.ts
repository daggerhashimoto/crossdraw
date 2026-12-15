import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  addr,
  auth,
  keys,
  pda,
  systemProgram,
  rent,
  instructionSysvarAccount,
  type MarketConfig,
  type ReserveName,
} from "../settlement/addresses";
import { KLEND, FARMS } from "../settlement/ids";
import { pk } from "../settlement/packet";
export const PYTH_SOL = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const PYTH_USDC = "Dpw1EAVrSB1ibxiDQyTAW6Zip3J4Btk2x4SgApQCeFbX";
export const oracleFor = (key: ReserveName) =>
  key === "jl" ? PYTH_SOL : PYTH_USDC;
export function vaults(reserve: string) {
  const derive = (seed: string) =>
    pda(Buffer.from(seed), pk(reserve).toBuffer());
  return {
    reserveLiquiditySupply: derive("reserve_liq_supply"),
    feeReceiver: derive("fee_receiver"),
    reserveCollateralMint: derive("reserve_coll_mint"),
    reserveCollateralSupply: derive("reserve_coll_supply"),
  };
}

// Preserve deployment order. Even the readonly indexes enter the signed message.
export function lookupAddresses(m: MarketConfig) {
  return [
    ...new Set<string>([
      KLEND,
      FARMS,
      addr(TOKEN_PROGRAM_ID),
      addr(TOKEN_2022_PROGRAM_ID),
      systemProgram,
      rent,
      instructionSysvarAccount,
      m.markets.jlp,
      m.markets.main,
      auth(m.markets.jlp),
      auth(m.markets.main),
      m.mints.py,
      m.mints.us,
      m.mints.jl,
      ...keys.map((k) => m.reserves[k]),
      ...keys.map(oracleFor),
      ...keys.flatMap((k) => Object.values(vaults(m.reserves[k]))),
    ]),
  ];
}
