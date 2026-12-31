import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {checkSeries} from "./signed-series.ts";
import {replayPool} from "./qqq-receipts.ts";

const load=async(name:string)=>JSON.parse(await readFile(new URL("../public/qqq-"+name+".json",import.meta.url),"utf8"));
test("signed off-hours readings track both sides of the separate loan expiry",async()=>{
 const series=await load("observations");
 const run=await load("passive");
 const {rows,expiry,recovery}=replayPool(run);
 const other=replayPool(await load("pool"));
 assert.notEqual(rows[4].hash,other.rows[4].hash);
 assert.notEqual(replayPool(run).pool,other.pool);
 const summary=await checkSeries(series);
 assert.equal(summary.estimated+summary.held+summary.missing,13);
 assert.deepEqual([rows[2],rows[4],rows[5],rows[6]].map(r=>r.accepted),[true,false,true,true]);
 assert(rows[4].time>=expiry&&rows[5].time>rows[4].time&&rows[6].time>rows[5].time&&recovery>0);
 for(const [index,expected] of [[0,"estimate"],[0,"hold"],[1,"estimate"]] as const){
   assert(series.some((r:{state:string;priceAt:number}|null)=>r?.state===expected&&r.priceAt===run.posts[index].timestamp));
 }
});
test("missing samples do not count as an estimate and signed samples cannot be swapped",async()=>{
 const series=await load("observations");
 const before=await checkSeries(series);
 const i=before.states.indexOf("estimate");
 const j=before.states.indexOf("hold");
 assert(i>=0&&j>=0);
 const skipped=series.with(i,null);
 assert.equal((await checkSeries(skipped)).missing,before.missing+1);
 await assert.rejects(checkSeries(series.with(i,series[j])));
 await assert.rejects(checkSeries(series.with(i,{...series[i],availableCents:"999999999999"})));
 await assert.rejects(checkSeries(series.slice(1)));
});
