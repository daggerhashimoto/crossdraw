import { U } from "../src/devnet/intent";
import assert from "node:assert/strict";
import { writeFileSync, renameSync } from "node:fs";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { Q } from "../src/settlement/ids";
import { addr } from "../src/settlement/addresses";
import { marketInstructions } from "../src/settlement/builder";
import { burnFor, compileV0, hash } from "../src/settlement/packet";
import {
  m,
  assemble,
  observe,
  loadTable,
  telemetry,
} from "../src/devnet/market";
import { authority, devnet, publish, send } from "../src/devnet/rpc";
import { faucet, preparePosition } from "../src/devnet/prep";
import { receipt } from "../src/devnet/receipt";

const c = await devnet(),
  payer = authority();
assert(
  payer && addr(payer.publicKey) === m.authority,
  "Use the deployment authority",
);
const lender = Keypair.generate(),
  borrower = Keypair.generate();
await send(
  c,
  payer,
  [lender, borrower].map((user) =>
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: user.publicKey,
      lamports: user === lender ? 1_000_000 : 50_000_000,
    }),
  ),
);
const setup = [];
for (const [user, role] of [
  [lender, "lender"],
  [borrower, "borrower"],
] as const) {
  await faucet(c, payer, user.publicKey, role);
  const { tx, lifetime } = await preparePosition(c, user.publicKey, role);
  tx.sign([user]);
  const sig = await publish(c, tx, lifetime);
  setup.push(sig);
  console.log(role, addr(user.publicKey), sig);
}
const l = lender.publicKey,
  b = borrower.publicKey;
const { snapshot, obligation, state } = await observe(c, l, b);
assert.equal(state.cashPYUSD, 0n);
assert.equal(state.vaultPY, 0n);
assert.equal(telemetry(snapshot).utilization, 1);
const i = marketInstructions(m, snapshot, l, b, obligation);
const py = m.reserves.py;
const { tx: ordinary } = compileV0(
  l,
  (await c.getLatestBlockhash()).blockhash,
  [await loadTable(c)],
  [i.refresh(py), i.redeem(burnFor(snapshot[py], Q))],
);
ordinary.sign([lender]);
const { context, value } = await c.simulateTransaction(ordinary, {
  sigVerify: true,
});
assert.deepEqual(
  value.err,
  { InstructionError: [2, { Custom: 6008 }] },
  value.logs?.join("\n"),
);
const log = value.logs?.find(
  (line) => line.includes("InsufficientLiquidity") && line.includes("6008"),
);
assert(log, value.logs?.join("\n"));
console.log(log);
const commitment = hash(
  JSON.stringify(["Crossdraw Devnet proof", ...setup, String(Q), String(U)]),
);
const packet = await assemble(c, l, b, commitment);
packet.tx.sign([borrower, lender]);
const signature = await publish(c, packet.tx, packet.lifetime);
console.log("Confirmed", signature);
const proof = {
  setup,
  ordinary: { code: 6008, log, slot: context.slot },
  ...(await receipt(c, signature, packet)),
};
const file = "fixtures/devnet-deployment.json";
writeFileSync(file + ".tmp", JSON.stringify({ ...m, proof }, null, 2) + "\n");
renameSync(file + ".tmp", file);
console.log(proof);
