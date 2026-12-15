import { describe, it, expect } from "vitest";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import {
  AddressLookupTableAccount,
  Keypair,
  VersionedTransaction,
} from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import bs58 from "bs58";
import { KLEND, Q } from "../src/settlement/ids";
import { pk, hash, SF } from "../src/settlement/packet";
import {
  keys,
  addr,
  obligationFor,
  mintFor,
  marketFor,
  tokenProgram,
} from "../src/settlement/addresses";
import { lookupAddresses, vaults, oracleFor } from "../src/devnet/addresses";
import { m } from "../src/devnet/market";
import { buildExit } from "../src/settlement/live";
import { intentText, U, validFor } from "../src/devnet/intent";
import { verifyIntent, mergeSignature, wire } from "../src/devnet/signing";
import { checkHeight } from "../src/devnet/rpc";

const proof = m.proof;
const table = new AddressLookupTableAccount({
  key: pk(m.lut),
  state: {
    deactivationSlot: (1n << 64n) - 1n,
    lastExtendedSlot: 0,
    lastExtendedSlotStartIndex: 0,
    addresses: lookupAddresses(m).map(pk),
    authority: pk(m.authority),
  },
});
// Only the fields used by the builder matter here. Derive vaults and the
// 1:1 zero-rate exchange from public parameters, without fetching RPC state.
function snapshot() {
  return Object.fromEntries(
    keys.map((key) => {
      const id = m.reserves[key],
        v = vaults(id);
      const r = Reserve.decode(
        Buffer.concat([
          Reserve.discriminator,
          Buffer.alloc(Reserve.layout.span),
        ]),
      ).toJSON();
      r.lendingMarket = marketFor(m, key);
      r.config.tokenInfo.pythConfiguration.price = oracleFor(key);
      r.liquidity.mintPubkey = mintFor(m, key);
      r.liquidity.tokenProgram = addr(tokenProgram(key));
      r.liquidity.supplyVault = v.reserveLiquiditySupply;
      r.liquidity.feeVault = v.feeReceiver;
      r.collateral.mintPubkey = v.reserveCollateralMint;
      r.collateral.supplyVault = v.reserveCollateralSupply;
      if (key === "py") {
        r.collateral.mintTotalSupply = String(Q);
        r.liquidity.borrowedAmountSf = String(Q * SF);
      } else r.liquidity.totalAvailableAmount = String(2n * Q);
      return [id, Reserve.fromJSON(r)];
    }),
  );
}
function packet(
  lender = pk(proof.lender),
  borrower = pk(proof.borrower),
  debt = BigInt(proof.pre.debtPYUSD),
) {
  const commitment = hash(
    JSON.stringify([
      "Crossdraw Devnet proof",
      ...proof.setup,
      String(Q),
      String(U),
    ]),
  );
  return buildExit(m, snapshot(), [table], {
    lender,
    borrower,
    obligation: pk(obligationFor(m.markets.jlp, borrower)),
    debts: [m.reserves.py],
    debtPYUSD: debt,
    u: U,
    commitment,
    blockhash: proof.blockhash,
  });
}

describe("public Devnet deployment", () => {
  it("pins the markets, test assets and verified zero-cash accounting", () => {
    expect(m.cluster).toBe("devnet");
    expect(m.program).toBe(KLEND);
    expect(Object.keys(m).sort()).toEqual([
      "authority",
      "cluster",
      "lut",
      "markets",
      "mints",
      "oracles",
      "program",
      "proof",
      "reserves",
    ]);
    const ids = [
      ...Object.values(m.markets),
      ...Object.values(m.reserves),
      ...Object.values(m.mints),
      m.lut,
    ];
    expect(new Set(ids).size).toBe(10);
    for (const id of [
      ...ids,
      m.authority,
      proof.lender,
      proof.borrower,
      proof.obligation,
    ])
      expect(pk(id).toBase58()).toBe(id);
    for (const key of keys) expect(m.oracles[key]).toBe(oracleFor(key));
    expect(obligationFor(m.markets.jlp, pk(proof.borrower))).toBe(
      proof.obligation,
    );
    expect(proof.ordinary).toMatchObject({
      code: 6008,
      log: expect.stringContaining("InsufficientLiquidity"),
    });
    expect(proof.explorer).toBe(
      "https://explorer.solana.com/tx/" + proof.signature + "?cluster=devnet",
    );
    expect(proof.slot).toBeGreaterThanOrEqual(proof.preSlot);
    expect(proof.postSlot).toBeGreaterThanOrEqual(proof.slot);
    expect(proof.computeUnits).toBeGreaterThan(0);
    expect(proof.computeUnits).toBeLessThanOrEqual(1400000);
    expect(proof.pre.cashPYUSD).toBe("0");
    expect(proof.post.cashPYUSD).toBe("0");
    expect(proof.delta).toMatchObject({
      cashMain: "0",
      vaultMain: "0",
      vaultPY: "0",
      feesMain: "0",
      collateralJLP: "0",
      debtPYUSD: String(-Q),
      debtUSDC: String(U),
      lenderUSDC: String(U),
    });
    for (const key of Object.keys(proof.pre) as (keyof typeof proof.pre)[]) {
      expect(BigInt(proof.post[key]) - BigInt(proof.pre[key])).toBe(
        BigInt(proof.delta[key]),
      );
    }
  });
  it("reconstructs the exact confirmed v0 message and verifies its real transaction signature offline", () => {
    const { tx, messageHash } = packet();
    expect(tx.version).toBe(0);
    expect(tx.signatures).toHaveLength(2);
    expect(tx.message.addressTableLookups[0].accountKey.toBase58()).toBe(m.lut);
    expect(tx.serialize().length).toBeLessThanOrEqual(1232);
    expect(tx.serialize().length).toBe(proof.txBytes);
    expect(messageHash).toBe(proof.messageHash);
    expect(
      ed25519.verify(
        bs58.decode(proof.signature),
        tx.message.serialize(),
        pk(proof.lender).toBytes(),
      ),
    ).toBe(true);
  });
  it("supports full debt closure and rejects short debt or identical signers", () => {
    const { tx } = packet(undefined, undefined, Q);
    expect(tx.serialize().length).toBeLessThanOrEqual(1232);
    expect(() => packet(undefined, undefined, Q - 1n)).toThrow("Insufficient");
    expect(() => packet(pk(proof.borrower))).toThrow("distinct");
  });
});
describe("Devnet co-signing", () => {
  it("binds the canonical UTF-8 intent and expires independently of blockhashes", () => {
    const pair = generateKeyPairSync("ed25519");
    const lender = bs58.encode(
      Buffer.from(pair.publicKey.export({ format: "jwk" }).x!, "base64url"),
    );
    const now = Date.now(),
      intent = { lender, id: randomUUID(), expires: now + validFor };
    const message = Buffer.from(intentText(intent));
    const sig = sign(null, message, pair.privateKey).toString("base64");
    expect(verifyIntent(intent, sig, now)).toBe(hash(message));
    expect(() =>
      verifyIntent({ ...intent, id: randomUUID() }, sig, now),
    ).toThrow("signature");
    expect(() =>
      verifyIntent({ ...intent, lender: proof.lender }, sig, now),
    ).toThrow("signature");
    expect(() =>
      verifyIntent({ ...intent, expires: intent.expires + 1 }, sig, now),
    ).toThrow("signature");
    expect(() => verifyIntent(intent, sig, intent.expires)).toThrow("Expired");
  });
  it("merges independent wallet outputs and keeps the borrower signature when stripped by the lender", () => {
    const l = Keypair.generate(),
      b = Keypair.generate();
    const { tx, messageHash } = packet(l.publicKey, b.publicKey);
    const first = VersionedTransaction.deserialize(tx.serialize());
    first.sign([b]);
    const partial = mergeSignature(tx, wire(first), b.publicKey, messageHash);
    expect(tx.signatures[1].some(Boolean)).toBe(false);
    const second = VersionedTransaction.deserialize(tx.serialize());
    second.sign([l]);
    const final = mergeSignature(
      partial,
      wire(second),
      l.publicKey,
      messageHash,
    );
    for (const [index, key] of [l, b].entries())
      expect(
        ed25519.verify(
          final.signatures[index],
          tx.message.serialize(),
          key.publicKey.toBytes(),
        ),
      ).toBe(true);
    expect(() =>
      mergeSignature(final, wire(second), l.publicKey, messageHash),
    ).toThrow("duplicate");
  });
  it("rejects wrong slots, invalid signatures, mutated wire messages and stale hashes", () => {
    const l = Keypair.generate(),
      b = Keypair.generate();
    const { tx, messageHash } = packet(l.publicKey, b.publicKey);
    const out = VersionedTransaction.deserialize(tx.serialize());
    expect(() =>
      mergeSignature(tx, wire(out), b.publicKey, messageHash),
    ).toThrow("Invalid wallet");
    out.sign([l, b]);
    expect(() =>
      mergeSignature(tx, wire(out), b.publicKey, messageHash),
    ).toThrow("Unexpected");
    expect(() =>
      mergeSignature(tx, wire(out), pk(proof.lender), messageHash),
    ).toThrow("Wrong");
    expect(() =>
      mergeSignature(tx, wire(out), b.publicKey, hash("stale")),
    ).toThrow("changed");
    out.message.recentBlockhash = proof.lender;
    out.sign([b]);
    expect(() =>
      mergeSignature(tx, wire(out), b.publicKey, messageHash),
    ).toThrow("changed");
  });
  it("expires after the last valid block height", () => {
    expect(() => checkHeight(99, 100)).not.toThrow();
    expect(() => checkHeight(100, 100)).not.toThrow();
    expect(() => checkHeight(101, 100)).toThrow("expired");
    expect(() => checkHeight(101, NaN)).toThrow("expired");
  });
});
