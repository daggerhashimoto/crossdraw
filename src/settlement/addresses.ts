import {
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import { address } from "@solana/kit";
import {
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "@solana/spl-token";
import { KLEND } from "./ids";
import { pk } from "./packet";

export const addr = (key: PublicKey) => address(key.toBase58());
export const pda = (...seeds: Buffer[]) =>
  addr(PublicKey.findProgramAddressSync(seeds, pk(KLEND))[0]);
export const auth = (market: string) =>
  pda(Buffer.from("lma"), pk(market).toBuffer());
export const ata = (
  mint: string,
  user: PublicKey,
  program = TOKEN_PROGRAM_ID,
) => addr(getAssociatedTokenAddressSync(pk(mint), user, true, program));
export const systemProgram = addr(PublicKey.default),
  rent = addr(SYSVAR_RENT_PUBKEY),
  instructionSysvarAccount = addr(SYSVAR_INSTRUCTIONS_PUBKEY);
export const tokenProgram = (key: ReserveName) =>
  key === "py" || key === "flash" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
export const keys = ["py", "us", "jl", "flash"] as const;
export type ReserveName = (typeof keys)[number];
export interface MarketConfig {
  markets: { jlp: string; main: string };
  mints: { py: string; us: string; jl: string };
  reserves: Record<ReserveName, string>;
}
export function wallets(
  m: MarketConfig,
  collateralMint: string,
  lender: PublicKey,
  borrower: PublicKey,
) {
  return {
    lp: ata(m.mints.py, lender, TOKEN_2022_PROGRAM_ID),
    bp: ata(m.mints.py, borrower, TOKEN_2022_PROGRAM_ID),
    lu: ata(m.mints.us, lender),
    bu: ata(m.mints.us, borrower),
    bj: ata(m.mints.jl, borrower),
    lc: ata(collateralMint, lender),
  };
}
export const marketFor = (m: MarketConfig, key: ReserveName) =>
  key === "flash" ? m.markets.main : m.markets.jlp;
export const mintFor = (m: MarketConfig, key: ReserveName) =>
  m.mints[key === "flash" ? "py" : key];

export const obligationFor = (market: string, borrower: PublicKey) =>
  pda(
    Buffer.from([0, 0]),
    borrower.toBuffer(),
    pk(market).toBuffer(),
    Buffer.alloc(32),
    Buffer.alloc(32),
  );
export const metadataFor = (borrower: PublicKey) =>
  pda(Buffer.from("user_meta"), borrower.toBuffer());
