// Public RPC and Horizon reads only. Snapshot data are never passed to a signer.
import { positions, query, summarize } from "./blend-book.mjs";
import { units, decimal } from "./src/exit-model.ts";
import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import pool from "./public/stellar-reserves.json" with { type: "json" };
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const server = new rpc.Server("https://mainnet.sorobanrpc.com", { timeout: 22000 });
const { sequence } = await server.getLatestLedger();
const events = [];
const windows = [];
for (let j = 0; j < 11; j++) {
  const endLedger = sequence - 9000 * j,
    startLedger = endLedger - 9000;
  const result = await server.getEvents({
    startLedger,
    endLedger,
    filters: [
      {
        type: "contract",
        contractIds: [pool.pool],
        topics: [[xdr.ScVal.scvSymbol("borrow").toXDR("base64"), "*", "*"]],
      },
    ],
    limit: 500,
  });
  assert(result.events.length < 500);
  windows.push({ startLedger, endLedger, count: result.events.length });
  for (const e of result.events) {
    const [, asset, user] = e.topic.map((t) => scValToNative(t));
    assert.equal(String(e.contractId), pool.pool);
    events.push({ ledger: e.ledger, when: e.ledgerClosedAt, tx: e.txHash, asset, user });
  }
  await sleep(300);
}
const accounts = [...new Set(events.sort((a, b) => b.ledger - a.ledger).map((e) => e.user))].slice(0, 90);
console.log(windows, accounts.length);
const key = (tag, id) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(pool.pool).toScAddress(),
      durability: xdr.ContractDataDurability.persistent,
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(tag), new Address(id).toScVal()]),
    }),
  );
const keys = [...pool.reserves.map((a) => key("ResData", a)), ...accounts.map((a) => key("Positions", a))];
let evidence;
for (let i = 0; i < 6; i++) {
  const snapshot = await server.getLedgerEntries(...keys);
  const entries = snapshot.entries.map((e) => ({
    key: e.key.toXDR("base64"),
    raw: e.val.toXDR("base64"),
    last: e.lastModifiedLedgerSeq,
  }));
  evidence = { network: "public", pool: pool.pool, windows, events, ledger: snapshot.latestLedger, entries };

  const rows = positions(evidence);
  const sizes = [...rows.map((a) => a.xlm), decimal(rows.reduce((n, a) => n + units(a.xlm), 0n))];

  const quotes = await Promise.all(
    sizes.map(async (amount) => {
      const r = await fetch(query(amount), { signal: AbortSignal.timeout(12000), redirect: "error" });
      assert(r.ok);
      return {
        ledger: Number(r.headers.get("latest-ledger")),
        at: r.headers.get("date"),
        paths: (await r.json())._embedded.records,
      };
    }),
  );
  if (new Set(quotes.map((q) => q.ledger)).size === 1 && quotes[0].ledger === evidence.ledger) {
    evidence.quotes = quotes;
    break;
  }
  await sleep(1600);
}
assert(evidence?.quotes, "No same-ledger sample. Retry the capture.");
console.log(summarize(evidence));
await writeFile(
  process.argv[2] ?? "../target/current-blend-book.json",
  JSON.stringify(evidence, null, 2) + "\n",
);
