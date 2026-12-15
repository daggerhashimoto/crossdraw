import { getWallets } from "@wallet-standard/app";
import type {
  StandardConnectFeature,
  StandardEventsFeature,
} from "@wallet-standard/features";
import type {
  SolanaSignMessageFeature,
  SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import {
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  getTransactionDecoder,
  getCompiledTransactionMessageDecoder,
} from "@solana/kit";
import bs58 from "bs58";
import { intentText, U, validFor } from "../src/devnet/intent";
import deployment from "../fixtures/devnet-deployment.json";
import type { SessionView } from "../src/server/devnet";

const registry = getWallets();
type Wallet = ReturnType<typeof registry.get>[number];
type Features = StandardConnectFeature &
  SolanaSignMessageFeature &
  SolanaSignTransactionFeature &
  Partial<StandardEventsFeature>;
const features = (w: Wallet) => w.features as Features;
export function wallets() {
  return registry
    .get()
    .filter(
      (w) =>
        w.chains.includes("solana:devnet") &&
        features(w)["standard:connect"] &&
        features(w)["solana:signMessage"] &&
        features(w)[
          "solana:signTransaction"
        ]?.supportedTransactionVersions.includes(0),
    );
}
export function watchWallets(update: () => void) {
  const off = [
    registry.on("register", update),
    registry.on("unregister", update),
  ];
  return () => off.forEach((f) => f());
}
export async function connect(wallet: Wallet) {
  const f = features(wallet);
  const { accounts } = await f["standard:connect"].connect();
  const account = accounts.find(
    (a) =>
      a.chains.includes("solana:devnet") &&
      a.features.includes("solana:signTransaction") &&
      a.features.includes("solana:signMessage"),
  );
  if (
    !account ||
    account.address !== bs58.encode(Uint8Array.from(account.publicKey))
  )
    throw Error("Select a Solana Devnet wallet with message and v0 signing.");
  return { features: f, account, name: wallet.name };
}
export type Connected = Awaited<ReturnType<typeof connect>>;
const bytes = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const utf8 = (text: string) => new TextEncoder().encode(text);
async function digest(value: Uint8Array) {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(value));
  return [...new Uint8Array(hash)]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
async function verify(key: string, signature: Uint8Array, message: Uint8Array) {
  const publicKey = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(bs58.decode(key)),
    "Ed25519",
    false,
    ["verify"],
  );
  if (
    !(await crypto.subtle.verify(
      "Ed25519",
      publicKey,
      new Uint8Array(signature),
      new Uint8Array(message),
    ))
  )
    throw Error("Signature verification failed");
}
export async function signIntent({ features, account }: Connected) {
  const intent = {
    id: crypto.randomUUID(),
    lender: account.address,
    expires: Date.now() + validFor,
  };
  const message = utf8(intentText(intent));
  const [result] = await features["solana:signMessage"].signMessage({
    account,
    message,
  });
  if (encode(result.signedMessage) !== encode(message))
    throw Error("Wallet changed intent text");
  return { ...intent, signature: encode(result.signature) };
}
export async function verifyIntent(s: SessionView) {
  if (Date.now() >= s.intent.expires) throw Error("Intent expired");
  const text = utf8(intentText(s.intent));
  await verify(s.intent.lender, bytes(s.signature), text);
  return digest(text);
}
const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
async function usdcAccount(owner: string) {
  const seeds = [owner, tokenProgram, deployment.mints.us].map((key) =>
    getAddressEncoder().encode(address(key)),
  );
  const [ata] = await getProgramDerivedAddress({
    seeds,
    programAddress: address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
  });
  return ata;
}
export async function signPacket(
  { features, account }: Connected,
  packet: { wire: string; messageHash: string },
  session?: SessionView,
) {
  const transaction = bytes(packet.wire);
  const decoder = getTransactionDecoder();
  const { messageBytes, signatures } = decoder.decode(transaction);
  const raw = Uint8Array.from(messageBytes);
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (
    message.version !== 0 ||
    message.header.numSignerAccounts !== 2 ||
    (await digest(raw)) !== packet.messageHash
  )
    throw Error("Unexpected v0 message or hash");
  const [first, second] = message.staticAccounts;
  if (session) {
    const commitment = await verifyIntent(session);
    const { instructions } = message;
    const memo = instructions.at(-2),
      pay = instructions.at(-1);
    const amount = Uint8Array.from(pay?.data ?? []);
    const lookup = message.addressTableLookups?.[0];
    const accounts = pay?.accountIndices;
    if (
      first !== session.intent.lender ||
      second !== session.borrower ||
      account.address !== (session.packet?.partial ? first : second) ||
      message.addressTableLookups?.length !== 1 ||
      lookup?.lookupTableAddress !== deployment.lut ||
      message.staticAccounts[instructions[0].programAddressIndex] !==
        "ComputeBudget111111111111111111111111111111" ||
      !instructions
        .slice(1, -2)
        .every(
          (ix) =>
            message.staticAccounts[ix.programAddressIndex] ===
            deployment.program,
        ) ||
      !memo ||
      message.staticAccounts[memo.programAddressIndex] !==
        "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr" ||
      new TextDecoder().decode(Uint8Array.from(memo.data ?? [])) !==
        commitment ||
      !pay ||
      message.staticAccounts[pay.programAddressIndex] !== tokenProgram ||
      amount.length !== 10 ||
      amount[0] !== 12 ||
      amount[9] !== 6 ||
      new DataView(amount.buffer).getBigUint64(1, true) !== U ||
      !accounts ||
      accounts.length !== 4 ||
      accounts[3] !== 1 ||
      message.staticAccounts[accounts[0]] !== (await usdcAccount(second)) ||
      message.staticAccounts[accounts[2]] !== (await usdcAccount(first))
    )
      throw Error("Packet does not match the signed exit intent");
    if (account.address === first) {
      const sig = signatures[address(second)];
      if (!sig) throw Error("Missing borrower signature");
      await verify(second, Uint8Array.from(sig), raw);
    }
  } else if (first !== account.address || second !== deployment.authority)
    throw Error("Unexpected position setup signers");
  const [result] = await features["solana:signTransaction"].signTransaction({
    account,
    chain: "solana:devnet",
    transaction,
  });
  const signed = decoder.decode(result.signedTransaction);
  if (
    (await digest(Uint8Array.from(signed.messageBytes))) !== packet.messageHash
  )
    throw Error("Wallet modified the message");
  return encode(result.signedTransaction);
}
