// Opt-in live proof. Only disposable test accounts can sign via Playwright.
// The deployment authority stays in Node and funds rent on Devnet only.
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  PublicKey,
  SystemProgram,
  VersionedTransaction,
} from "@solana/web3.js";
import { devnet, authority, send } from "../src/devnet/rpc";
import { m } from "../src/devnet/market";
import { hash } from "../src/settlement/packet";
import type { SessionView } from "../src/server/devnet";

const origin = "http://127.0.0.1:" + (process.env.PORT || 5173);
const c = await devnet(),
  payer = authority();
assert(payer?.publicKey.toBase58() === m.authority);
const browser = await chromium.launch();
const errors: string[] = [];
const hashes: string[] = [];
async function participant() {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", async (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + (await r.text()));
  });
  const pair = generateKeyPairSync("ed25519");
  const key = new PublicKey(
    Buffer.from(pair.publicKey.export({ format: "jwk" }).x!, "base64url"),
  );
  await page.exposeFunction(
    "testWallet",
    (data: number[], transaction: boolean) => {
      assert.equal(new URL(page.url()).origin, origin);
      if (!transaction)
        return [...sign(null, Buffer.from(data), pair.privateKey)];
      const tx = VersionedTransaction.deserialize(Uint8Array.from(data));
      const msg = tx.message.serialize();
      if (tx.message.staticAccountKeys[1].toBase58() !== m.authority)
        hashes.push(hash(msg));
      tx.addSignature(key, sign(null, msg, pair.privateKey));
      return [...tx.serialize()];
    },
  );
  await page.addInitScript(
    ({ address, bytes, origin }) => {
      if (location.origin !== origin) return;
      // tsx preserves function names via a helper outside the serialized script.
      Object.assign(globalThis, {
        __name(fn: unknown) {
          return fn;
        },
      });
      const test = (
        window as unknown as {
          testWallet: (data: number[], tx: boolean) => Promise<number[]>;
        }
      ).testWallet;
      const chains = ["solana:devnet"];
      const account = {
        address,
        publicKey: Uint8Array.from(bytes),
        chains,
        features: ["solana:signMessage", "solana:signTransaction"],
      };
      const wallet = {
        name: "Test wallet",
        version: "1.0.0",
        accounts: [account],
        chains,
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => ({ accounts: [account] }),
          },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async ({ message }: { message: Uint8Array }) => [
              {
                signedMessage: message,
                signature: Uint8Array.from(await test([...message], false)),
              },
            ],
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: [0],
            signTransaction: async ({
              transaction,
              chain,
            }: {
              transaction: Uint8Array;
              chain: string;
            }) => {
              if (chain !== "solana:devnet") throw Error("Wrong cluster");
              return [
                {
                  signedTransaction: Uint8Array.from(
                    await test([...transaction], true),
                  ),
                },
              ];
            },
          },
        },
      };
      window.addEventListener("wallet-standard:app-ready", (e) =>
        (e as CustomEvent).detail.register(wallet),
      );
    },
    { address: key.toBase58(), bytes: [...key.toBytes()], origin },
  );
  return { page, key };
}
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
async function until(p: Page, text: string) {
  await p
    .getByText(text)
    .first()
    .or(p.getByRole("alert"))
    .first()
    .waitFor({ timeout: 65000 });
  assert.deepEqual(await p.getByRole("alert").allTextContents(), []);
}
try {
  const lender = await participant(),
    borrower = await participant();
  const a = lender.page,
    b = borrower.page;
  await a.goto(origin + "/?devnet");
  await until(a, "Prepare lender position");
  assert.deepEqual(errors, []);
  await click(a, "Connect Test wallet");
  await send(
    c,
    payer,
    [lender, borrower].map(({ key }) =>
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: key,
        lamports: key === lender.key ? 12_000_000 : 65_000_000,
      }),
    ),
  );
  await click(a, "Prepare lender position");
  await until(a, "Position ready");
  await click(a, "Sign lender intent");
  await until(a, "Copy intent link");
  console.log("Signed intent", a.url());
  await b.goto(a.url());
  await click(b, "Connect Test wallet");
  await click(b, "Prepare borrower position");
  await until(b, "Position ready");
  await click(b, "Accept and sign");
  await until(b, "Borrower signed");
  await until(a, "Borrower signed");
  await click(a, "Verify, sign and send");
  for (const p of [a, b]) await until(p, "Settled on Devnet");
  const id = new URL(a.url()).searchParams.get("devnet");
  const data: SessionView = await (
    await fetch(origin + "/api/devnet/intents/" + id)
  ).json();
  assert(data.receipt && data.sent === data.receipt.signature);
  assert.deepEqual(hashes, [
    data.receipt.messageHash,
    data.receipt.messageHash,
  ]);
  assert.equal(data.receipt.delta.lenderUSDC, "15968856646");
  assert.equal(data.receipt.delta.cashMain, "0");
  assert.deepEqual(errors, []);
  console.log(
    "Wallet Standard",
    data.receipt.explorer,
    data.receipt.slot,
    data.receipt.txBytes,
    data.receipt.computeUnits,
  );
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
