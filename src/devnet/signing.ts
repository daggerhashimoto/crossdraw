import assert from "node:assert/strict";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { hash, pk } from "../settlement/packet";
import { intentText, validFor, type Intent } from "./intent";

export function walletKey(value: unknown) {
  assert(typeof value === "string", "Wallet address required");
  const key = pk(value);
  assert(
    value === key.toBase58() && PublicKey.isOnCurve(key.toBytes()),
    "Invalid wallet",
  );
  return key;
}

export function verifyIntent(
  intent: Intent,
  signature: string,
  now = Date.now(),
) {
  const lender = walletKey(intent.lender);
  assert(
    typeof intent.id === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(intent.id),
    "Invalid request ID",
  );
  assert(
    Number.isSafeInteger(intent.expires) &&
      intent.expires > now &&
      intent.expires <= now + validFor + 5000,
    "Expired or invalid intent",
  );
  const text = intentText(intent);
  const bytes = Buffer.from(signature, "base64");
  assert(
    bytes.length === 64 &&
      ed25519.verify(bytes, Buffer.from(text), lender.toBytes(), {
        zip215: false,
      }),
    "Invalid intent signature",
  );
  return hash(text);
}

export function wire(tx: VersionedTransaction) {
  return Buffer.from(tx.serialize()).toString("base64");
}

// Only import the requested signature. Wallets may strip other signatures,
// but may never substitute a different message or a different signer.
export function mergeSignature(
  original: VersionedTransaction,
  encoded: string,
  signer: PublicKey,
  expectedHash: string,
) {
  const bytes = Buffer.from(encoded, "base64");
  assert(bytes.length === original.serialize().length, "Wrong packet size");
  const returned = VersionedTransaction.deserialize(bytes);
  const message = original.message.serialize();
  assert(
    hash(message) === expectedHash &&
      Buffer.from(message).equals(returned.message.serialize()),
    "Message changed",
  );
  const slot = original.message.staticAccountKeys
    .slice(0, original.signatures.length)
    .findIndex((k) => k.equals(signer));
  assert(
    slot >= 0 && !original.signatures[slot].some(Boolean),
    "Wrong or duplicate signer",
  );
  for (const [i, sig] of returned.signatures.entries()) {
    if (i === slot)
      assert(
        ed25519.verify(sig, message, signer.toBytes(), { zip215: false }),
        "Invalid wallet signature",
      );
    else if (sig.some(Boolean))
      assert(
        Buffer.from(sig).equals(original.signatures[i]),
        "Unexpected signature",
      );
  }
  const merged = VersionedTransaction.deserialize(original.serialize());
  merged.addSignature(signer, returned.signatures[slot]);
  return merged;
}
