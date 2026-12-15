import { Keypair, PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import type { LiteSVM } from "litesvm";
import { JLP_MARKET, MAIN, JL, PY, US, FLASH, PYUSD, JLP, USDC } from "./ids";
import { marketInstructions } from "./builder";
import { ata as associated, obligationFor } from "./addresses";
import { pk, reserve } from "./vm";
import { createHash } from "node:crypto";

// Public deterministic test identities. Never load a wallet or use a live blockhash.
function disposable(label: string) {
  return Keypair.fromSeed(
    createHash("sha256")
      .update("crossdraw-local-only/v2/" + label)
      .digest(),
  );
}
export const lender = disposable("lender"),
  borrower = disposable("borrower");

export const obligationKey = obligationFor(JLP_MARKET, borrower.publicKey);
export const localMarkets = {
  markets: { jlp: JLP_MARKET, main: MAIN },
  mints: { py: PYUSD, us: USDC, jl: JLP },
  reserves: { py: PY, us: US, jl: JL, flash: FLASH },
};
export const tokenProgramFor = (mint: string) =>
  mint === PYUSD ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
export const ata = (mint: string, key: PublicKey) =>
  associated(mint, key, tokenProgramFor(mint));
export const lp = ata(PYUSD, lender.publicKey),
  bp = ata(PYUSD, borrower.publicKey),
  lu = ata(USDC, lender.publicKey),
  bu = ata(USDC, borrower.publicKey),
  bj = ata(JLP, borrower.publicKey);

export function instructions(vm: LiteSVM) {
  return marketInstructions(
    localMarkets,
    Object.fromEntries(
      Object.values(localMarkets.reserves).map((id) => [id, reserve(vm, id)]),
    ),
    lender.publicKey,
    borrower.publicKey,
    pk(obligationKey),
  );
}
