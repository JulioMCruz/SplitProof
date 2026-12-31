import archive from "./public/yieldblox.json" with { type: "json" };
import { historyUrl, incident } from "./src/incident.ts";
import assert from "node:assert/strict";
const r = await incident(archive);
console.log(r.decision, r.minimum, [1, 7, 30].map(r.window));
if (!process.argv.includes("--offline")) {
  const get = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw Error(res.status + " " + url);
    return res.json();
  };
  const days = (await get(historyUrl))._embedded.records.map(
    ({ timestamp, trade_count, counter_volume, close }) => ({
      timestamp,
      trade_count,
      counter_volume,
      close,
    }),
  );
  assert.deepEqual(days, archive.days);
  for (const item of archive.transactions) {
    const url = "https://horizon.stellar.org/transactions/" + item.hash;
    const [t, o] = await Promise.all([get(url), get(url + "/operations")]);
    const [op] = o._embedded.records;
    assert(
      t.successful &&
        t.hash === item.hash &&
        t.created_at === item.time &&
        t.ledger === item.ledger &&
        op.transaction_hash === t.hash &&
        op.created_at === item.time,
    );
    assert.deepEqual(op.asset_balance_changes, [item.change]);
    console.log(t.hash, "confirmed");
  }
  console.log("Horizon verified four transfers and thirty daily aggregates.");
}
