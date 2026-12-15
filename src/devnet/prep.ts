import assert from "node:assert/strict";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction as createAta,
  createMintToCheckedInstruction as mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  addr,
  ata,
  obligationFor,
  tokenProgram,
} from "../settlement/addresses";
import {
  marketInstructions,
  type ReserveSnapshot,
} from "../settlement/builder";
import { Q } from "../settlement/ids";
import { pk, compileV0, type Ix } from "../settlement/packet";
import { cash } from "../settlement/live";
import { m, reserves, position, loadTable } from "./market";
import { send, simulate } from "./rpc";

export type Role = "lender" | "borrower";
const collateral = 2_000_000_000n;
const { py, jl, us } = m.reserves;
function faucetSteps(
  snapshot: ReserveSnapshot,
  payer: PublicKey,
  user: PublicKey,
  role: Role,
) {
  const authority = pk(m.authority);
  assert(
    PublicKey.isOnCurve(user.toBytes()) && !user.equals(authority),
    "Use a separate test wallet",
  );
  const extra =
    role === "lender" ? snapshot[py].collateral.mintPubkey : m.mints.jl;
  const steps = [m.mints.py, m.mints.us, extra].map((mint) => {
    const program = mint === m.mints.py ? tokenProgram("py") : TOKEN_PROGRAM_ID;
    return createAta(
      payer,
      pk(ata(mint, user, program)),
      user,
      pk(mint),
      program,
    );
  });
  const key = role === "lender" ? "py" : "jl",
    mint = m.mints[key],
    program = tokenProgram(key);
  return [
    ...steps,
    mintTo(
      pk(mint),
      pk(ata(mint, user, program)),
      authority,
      key === "py" ? Q : collateral,
      6,
      [],
      program,
    ),
  ];
}
export async function faucet(
  c: Connection,
  authority: Keypair,
  user: PublicKey,
  role: Role,
) {
  assert.equal(addr(authority.publicKey), m.authority);
  return send(
    c,
    authority,
    faucetSteps((await reserves(c)).snapshot, authority.publicKey, user, role),
  );
}

// Only the wallet can open its position. No server-held trading keys.
export async function preparePosition(
  c: Connection,
  user: PublicKey,
  role: Role,
  withFaucet = false,
) {
  const [{ snapshot, slot }, table] = await Promise.all([
    reserves(c),
    loadTable(c),
  ]);
  const i = marketInstructions(
    m,
    snapshot,
    user,
    user,
    pk(obligationFor(m.markets.jlp, user)),
  );
  const steps: Ix[] = withFaucet ? faucetSteps(snapshot, user, user, role) : [];
  if (role === "lender") {
    if (withFaucet)
      assert(
        cash(snapshot[py]) < Q,
        "A lender deposit is already pending. Prepare the borrower next.",
      );
    steps.push(i.refresh(py), i.deposit(Q));
  } else {
    const available = cash(snapshot[py]);
    assert(available >= Q, "Prepare the lender position first");
    assert(
      available <= Q + 100_000n || !withFaucet,
      "Multiple lender positions pending. Only a single 16k draw is allowed.",
    );
    const [meta, ob] = await c.getMultipleAccountsInfo([
      pk(i.metadata),
      pk(i.obligation),
    ]);
    if (!meta) steps.push(i.init[0]);
    if (!ob) steps.push(i.init[1]);
    const existing = ob ? position(ob, user) : undefined;
    const debts = existing?.debts ?? [];
    const refresh = () => [i.refresh(jl), i.refresh(py), i.refresh(us)];
    steps.push(
      ...refresh(),
      existing?.collateralJLP ? i.refreshDebt(...debts) : i.empty,
      i.collateral(collateral),
      ...refresh(),
      i.refreshDebt(...debts),
      i.borrow(py, available),
    );
  }
  const lifetime = await c.getLatestBlockhash({ minContextSlot: slot });
  const { tx } = compileV0(user, lifetime.blockhash, [table], steps);
  await simulate(c, tx, false);
  return { tx, lifetime };
}
