// Recheck frozen QQQ receipts using the testnet transaction metadata.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Address, scValToNative } from "@stellar/stellar-sdk";
import { LIVE } from "./src/stocks.ts";
import { patiently, server } from "./src/stage.ts";

const recorded=JSON.parse(await readFile(new URL("./src/price-run.json",import.meta.url)));
assert.equal(recorded.length,2);
for (const row of recorded) {
  assert.match(row.tx,/^[0-9a-f]{64}$/);
  const tx=await patiently(async()=>{
    const response=await server.getTransaction(row.tx);
    assert.equal(response.status,"SUCCESS");
    return response;
  });
  assert.equal(tx.ledger,row.ledger);
  assert.equal(Number(tx.createdAt),row.time);
  const events=tx.events.contractEventsXdr.flat();
  const matches=events.filter(e=>e.contractId && Address.contract(e.contractId.value).toString()===LIVE.feed &&
    e.body.v0.topics.map(t=>scValToNative(t)).join("/")==="posted/QQQ");
  assert.equal(matches.length,1);
  const data=scValToNative(matches[0].body.v0.data);
  assert.equal(Number(data.timestamp),row.asOf);
  assert.equal(Number(data.price),row.price);
  console.log(row.ledger,row.tx,row.price,row.asOf,row.time-row.asOf);
}
assert(recorded[1].asOf>recorded[0].asOf && recorded[1].time>recorded[0].time);
