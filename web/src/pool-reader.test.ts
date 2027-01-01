import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rpc, Networks, xdr } from "@stellar/stellar-sdk";
import { capturePool, examples, replayPool, validateInput, type Observation } from "./pool-reader.ts";
const example = (i = 0): Observation =>
  JSON.parse(
    readFileSync(new URL("../public/pools/screen-" + examples[i].id + ".json", import.meta.url), "utf8"),
  );
test("Four public contracts match pinned factory, WASM and backstop", () => {
  const result = examples.map((_, i) => replayPool(example(i)));
  assert.deepEqual(
    result.map((r) => r.name),
    ["Fixed v2.1", "YieldBlox", "Fixed", "YieldBlent"],
  );
  assert.match(result[1].reason!, /status 3/);
  for (const r of result.slice(2)) {
    assert.match(r.family.name, /BLNT/);
    assert.equal(r.model, null);
  }
});
test("Stellar snapshot separates the individual and pool boundaries", () => {
  const d = example(),
    r = replayPool(d).model!;
  assert.equal(r.debt, "521.5609071");
  assert.equal(r.together, "1222.7661056");
  assert.equal(r.room, "335.0303401");
  assert.equal(replayPool(d, 0, r.room).model!.decision, "WITHIN_SCREEN");
  assert.equal(replayPool(d, 0, "335.0303402").model!.decision, "LIMIT");
  assert.equal(replayPool(d, 3800).model!.flagged, 0);
  const m = replayPool(d, 3900).model!;
  assert.equal(m.limit, "522.5206609");
  assert.equal(m.deficit, "4.4253105");
  assert.equal(m.flagged, 1);
  assert.equal(m.decision, "HOLD");
});
test("Do not price an unrecognized deployment or mix ledgers, assets or feeds", () => {
  const mutations: ((d: Observation) => void)[] = [
    (d) => {
      d.pool = examples[1].id;
    },
    (d) => {
      d.accounts[1] = d.accounts[0];
    },
    (d) => {
      d.entries[0].last = d.ledger + 1;
    },
    (d) => {
      d.entries[1].key = d.entries[0].key;
    },
    (d) => {
      d.quotes[0].ledger++;
    },
    (d) => {
      d.quotes[1].records[0].destination_asset_issuer = d.accounts[0];
    },
    (d) => {
      d.quotes[0].amount = "1.0000000";
    },
    (d) => {
      d.feed[0].oracle = d.pool;
    },
    (d) => {
      d.feed[0].ledger -= 20;
    },
  ];
  for (const mutate of mutations) {
    const d = example();
    mutate(d);
    assert.throws(() => replayPool(d));
  }
});
test("No result when one side is missing or the price is stale", () => {
  const d = example();
  d.at += 1800;
  assert.equal(replayPool(d).model, null);
  d.at -= 1800;
  d.quotes = [];
  assert.equal(replayPool(d).model, null);
  assert.throws(() => validateInput(d.accounts[0], []));
  assert.throws(() => validateInput(d.pool, ["S123"]));
});
test("An unaligned read cannot be used for credit, even when the other provider has a complete book", () => {
  const a = example(),
    b = example();
  a.feed = [];
  b.ledger += 1;
  assert.equal(replayPool(a).model, null);
  assert.throws(() => replayPool(b));
  const retry = example();
  retry.source = "https://soroban-rpc.mainnet.stellar.gateway.fm";
  assert.equal(replayPool(retry).model?.room, "335.0303401");
});
test("Re-read one complete book from the second RPC after five misaligned ledgers", async (t) => {
  const data = example();
  let provider = 0,
    attempts = 0,
    feeds = 0;
  t.mock.method(Date, "now", () => data.at * 1000);
  t.mock.method(rpc.Server.prototype, "getNetwork", async () => {
    provider++;
    return { passphrase: Networks.PUBLIC };
  });
  t.mock.method(rpc.Server.prototype, "getLedgerEntries", async () => {
    attempts++;
    return {
      latestLedger: data.ledger,
      entries: data.entries.map((r) => ({
        key: xdr.LedgerKey.fromXDR(r.key, "base64"),
        val: xdr.LedgerEntryData.fromXDR(r.raw, "base64"),
        lastModifiedLedgerSeq: r.last,
      })),
    };
  });
  t.mock.method(rpc.Server.prototype, "simulateTransaction", async () => ({
    latestLedger: data.ledger,
    transactionData: {},
    result: { retval: xdr.ScVal.fromXDR(data.feed[feeds++ % 2].raw, "base64") },
  }));
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const amount = new URL(url).searchParams.get("source_amount");
    const q = data.quotes.find((x) => x.amount === amount)!;
    return Response.json(
      { _embedded: { records: q.records } },
      { headers: { "latest-ledger": String(data.ledger + (provider === 1 ? 1 : 0)) } },
    );
  });
  const result = await capturePool(data.pool, data.accounts);
  assert.equal(attempts, 6);
  assert.equal(provider, 2);
  assert.equal(result.source, "https://soroban-rpc.mainnet.stellar.gateway.fm");
  assert.deepEqual(result.accounts, data.accounts);
  assert.equal(replayPool(result).model?.room, "335.0303401");
});
