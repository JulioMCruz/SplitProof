// The entries of Stellar's main network that two tests start from, `mainnet.rs` and `mainnet_stock.rs` in
// `contracts/oracle/tests`: the real BENJI, the real SNDK, the real USDC and Blend's real code. It only
// reads, and needs no key.
//
//   node src/snapshot.ts           compares the files in this repository with the network
//   node src/snapshot.ts --write   makes the files again
//
// `stellar snapshot create` makes the same kind of file out of the network's archives, which is a much
// larger download. These entries come from two public servers instead, and both have to say the same.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Asset, Networks, hash, rpc, xdr } from "@stellar/stellar-sdk";

const SERVERS = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm"];
const DATA = new URL("../../contracts/oracle/tests/data/", import.meta.url);
const BLEND = new URL("../../vendor/blend_pool_v2.wasm", import.meta.url);

const BENJI = "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
/** Issues the 47 stock tokens of stocks.json. */
const STOCKS = "GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA";
const USDC = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** "Fixed v2.1", the pool in the reward zone of Blend's newest backstop. Blend's list of contracts:
    https://docs.blend.capital/mainnet-deployments */
const POOL = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";
const POOL_CODE = createHash("sha256").update(readFileSync(BLEND)).digest("hex");

const account = (id: string) => xdr.LedgerKey.fromJson({ account: { account_id: id } });
const contract = (id: string) =>
  xdr.LedgerKey.fromJson({
    contract_data: { contract: id, key: "ledger_key_contract_instance", durability: "persistent" },
  });
/** The address of an asset's own contract follows from the asset. */
const asset = (code: string, issuer: string) => new Asset(code, issuer).contractId(Networks.PUBLIC);

type Wanted = [what: string, key: xdr.LedgerKey][];
const FILES: Record<string, Wanted> = {
  "mainnet.json": [
    ["The account that issues BENJI, Franklin Templeton's fund", account(BENJI)],
    ["BENJI's own contract", contract(asset("BENJI", BENJI))],
    ["The account that issues USDC, Circle", account(USDC)],
    ["USDC's own contract", contract(asset("USDC", USDC))],
    ["Fixed v2.1, a Blend pool that is open", contract(POOL)],
    ["The code of Blend's v2.1 pools", xdr.LedgerKey.fromJson({ contract_code: { hash: POOL_CODE } })],
  ],
  "mainnet-stock.json": [
    ["The account that issues the stock tokens", account(STOCKS)],
    ["SNDK's own contract", contract(asset("SNDK", STOCKS))],
  ],
};
const ARCHIVAL = xdr.LedgerKey.fromJson({ config_setting: { config_setting_id: "state_archival" } });

type Json = Record<string, any>;
type Snapshot = Json & { sequence_number: number; ledger_entries: Json[] };

/** Everything at one ledger, or nothing if the network moved on between the two questions. */
async function read(url: string, wanted: Wanted): Promise<Snapshot | null> {
  const server = new rpc.Server(url, { timeout: 20_000 });
  const latest = await server._getLatestLedger();
  const keys = [...wanted.map(([, key]) => key), ARCHIVAL];
  const { entries = [], latestLedger } = await server._getLedgerEntries(...keys);
  if (latestLedger !== latest.sequence) return null;

  const found = keys.map((key) => entries.find((entry) => entry.key === key.toXDR("base64")));
  const data = (index: number) =>
    xdr.LedgerEntryData.fromXDR(found[index]!.xdr, "base64").toJson() as Json;
  const missing = wanted.filter((_, index) => !found[index]).map(([what]) => what);
  if (missing.length) throw new Error(`Not on the network: ${missing.join(", ")}.`);
  const header = xdr.LedgerHeader.fromXDR(latest.headerXdr, "base64").toJson() as Json;
  const { state_archival: life } = data(wanted.length).config_setting;

  return {
    about: `Read from Stellar's main network by web/src/snapshot.ts, at ledger ${latest.sequence}.`,
    protocol_version: header.ledger_version,
    sequence_number: latest.sequence,
    timestamp: Number(header.scp_value.close_time),
    network_id: Buffer.from(hash(Networks.PUBLIC)).toString("hex"),
    base_reserve: header.base_reserve,
    min_persistent_entry_ttl: life.min_persistent_ttl,
    min_temp_entry_ttl: life.min_temporary_ttl,
    max_entry_ttl: life.max_entry_ttl,
    ledger_entries: wanted.map(([what, key], index) => {
      const entry = found[index] as rpc.Api.RawLedgerEntryResult & { extXdr?: string };
      return {
        what,
        // Ask any Stellar RPC server for this with `getLedgerEntries`.
        key: key.toXDR("base64"),
        entry: {
          last_modified_ledger_seq: entry.lastModifiedLedgerSeq,
          data: data(index),
          ext: entry.extXdr ? xdr.LedgerEntryExt.fromXDR(entry.extXdr, "base64").toJson() : "v0",
        },
        // Accounts do not expire.
        live_until: entry.liveUntilLedgerSeq ?? null,
      };
    }),
  };
}

async function settled(url: string, wanted: Wanted): Promise<Snapshot> {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const snapshot = await read(url, wanted);
    if (snapshot) return snapshot;
    await new Promise((done) => setTimeout(done, 1_500));
  }
  throw new Error(`${url} never gave both answers at the same ledger.`);
}

const same = (one: Json, other: Json) => JSON.stringify(one.entry) === JSON.stringify(other.entry);

// An issuer's account also counts its own transactions, every night. What the tests use are its switches.
const switches = ({ entry }: Json) => entry.data.account?.flags as number | undefined;
const matches = (one: Json, other: Json) =>
  switches(one) === undefined ? same(one, other) : switches(one) === switches(other);

for (const [name, wanted] of Object.entries(FILES)) {
  const [now, second] = [await settled(SERVERS[0]!, wanted), await settled(SERVERS[1]!, wanted)];
  if (!now.ledger_entries.every((entry, index) => same(entry, second.ledger_entries[index]!))) {
    throw new Error("The two servers do not say the same. Try again in a minute.");
  }
  const code = now.ledger_entries.at(-1)!.entry.data.contract_code?.code as string | undefined;
  if (code && createHash("sha256").update(Buffer.from(code, "hex")).digest("hex") !== POOL_CODE) {
    throw new Error("Blend's code on the network is not the one in vendor/.");
  }

  const file = new URL(name, DATA);
  if (process.argv.includes("--write") || !existsSync(file)) {
    writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`);
  }
  const saved: Snapshot = JSON.parse(readFileSync(file, "utf8"));
  console.log(`${name} is from ledger ${saved.sequence_number}, the network is at ${now.sequence_number}.\n`);
  for (const [index, entry] of now.ledger_entries.entries()) {
    const last = entry.entry.last_modified_ledger_seq;
    const equal = matches(entry, saved.ledger_entries[index]!);
    console.log(`  ${equal ? "same   " : "changed"} ${entry.what} (last changed at ledger ${last})`);
  }
  console.log();
}
console.log(`Blend's code on the network is vendor/blend_pool_v2.wasm, ${POOL_CODE}.`);
