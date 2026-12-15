import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { Reserve } from "@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  KLEND,
  FARMS,
  MAIN,
  JLP_MARKET,
  RESERVES,
  TABLES,
} from "../src/settlement/ids";

const rpc = "https://solana-rpc.publicnode.com";
const c = new Connection(rpc, "finalized");
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const pk = (s: string) => new PublicKey(s);
const programs = [];
for (const [name, id] of Object.entries({ klend: KLEND, farms: FARMS })) {
  const program = await c.getAccountInfo(pk(id));
  assert(program?.executable && program.data.readUInt32LE() === 2);
  const programData = new PublicKey(program.data.subarray(4, 36));
  const { value, context } = await c.getAccountInfoAndContext(programData);
  assert(
    value &&
      value.owner.equals(program.owner) &&
      value.data.readUInt32LE() === 3,
  );
  const bytes = value.data.subarray(45);
  assert(bytes.subarray(0, 4).equals(Buffer.from("\x7fELF")));
  const info = {
    id,
    programData: programData.toBase58(),
    slot: context.slot,
    deployed: Number(value.data.readBigUInt64LE(4)),
    file: "fixtures/" + name + ".so",
    size: bytes.length,
    sha256: hash(bytes),
  };
  console.log(info);
  programs.push(info);
  writeFileSync(info.file, bytes);
}
const addresses = new Set([
  JLP_MARKET,
  MAIN,
  ...RESERVES,
  ...TABLES,
  SYSVAR_CLOCK_PUBKEY.toBase58(),
]);
for (const acc of await c.getMultipleAccountsInfo(RESERVES.map(pk))) {
  assert(acc && acc.owner.equals(pk(KLEND)));
  const r = Reserve.decode(acc.data);
  for (const key of [
    r.farmCollateral,
    r.farmDebt,
    r.config.tokenInfo.scopeConfiguration.priceFeed,
    r.liquidity.mintPubkey,
    r.liquidity.supplyVault,
    r.liquidity.feeVault,
    r.collateral.mintPubkey,
    r.collateral.supplyVault,
  ]) {
    if (key !== PublicKey.default.toBase58()) addresses.add(key);
  }
}
const keys = [...addresses];
const accountRpc = "https://api.mainnet-beta.solana.com";
const {
  context: { slot },
  value,
} = await new Connection(
  accountRpc,
  "finalized",
).getMultipleAccountsInfoAndContext(keys.map(pk));
const accounts = Object.fromEntries(
  value.map((a, i) => {
    assert(a, keys[i]);
    return [
      keys[i],
      {
        owner: a.owner.toBase58(),
        lamports: a.lamports,
        data: a.data.toString("base64"),
      },
    ];
  }),
);
const clock = Buffer.from(
  accounts[SYSVAR_CLOCK_PUBKEY.toBase58()].data,
  "base64",
);
assert.equal(Number(clock.readBigUInt64LE()), slot);
const timestamp = Number(clock.readBigInt64LE(32));
const payload = { rpc, accountRpc, slot, timestamp, programs, accounts };
const sha256 = hash(JSON.stringify(payload));
writeFileSync(
  "fixtures/mainnet-snapshot.json",
  JSON.stringify({ ...payload, sha256 }, null, 2) + "\n",
);
console.log({ slot, timestamp, sha256, count: keys.length });
