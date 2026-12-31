// Public reads only. No private key, wallet, signing or transaction submission.
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {checkSeries} from "./src/signed-series.ts";
import {checkCycle} from "./src/quote-cycle.ts";
import {replayPool,verifyPool} from "./src/qqq-receipts.ts";
import {verifyDay,firstDay,sessionSummary} from "./src/session.ts";
import {listing} from "./src/listing.ts";
import "./verify-debt.mjs";
const archived=name=>readFile(new URL("./public/qqq-"+name+".json",import.meta.url),"utf8").then(JSON.parse);
const offline=process.argv.includes("--offline");
const cycle=await archived("cycle");
await checkCycle(cycle);
console.log("Ed25519 verified · three advisory QQQ reports");
const series=await archived("observations");
const summary=await checkSeries(series);
console.log("Off-hours testnet drill · signed QQQ decisions",summary);
console.log("Archive SHA-256",createHash("sha256").update(JSON.stringify(series)).digest("hex"));
const runs=await Promise.all(["pool","passive"].map(archived));
const ids=new Set(runs.flatMap(r=>[...r.posts,...r.steps].map(t=>t.hash)));
assert.equal(ids.size,28);
assert.notEqual(runs[0].account,runs[1].account);
for(const [i,run] of runs.entries()){
 const {pool,rows,recovery}=replayPool(run);
 console.log(i?"Wait for external post":"Controlled price update",pool,"Stage WASM",run.digest);
 console.table(rows.map(({label,age,accepted,amount,debtShares,balance})=>({label,age,accepted,amount,debtShares,balance})));
 console.log(recovery,"seconds from rejection to new loan");
 if(!offline)console.log(await verifyPool(run),"Stellar transactions matched");
}
if(offline){
 console.log("Offline replay only. No ledger inclusion or live availability check.");
}else{
 const live=await listing().catch(()=>listing("https://soroban-rpc.mainnet.stellar.gateway.fm"));
 console.log("Stellar mainnet reserve ledger",live.ledger,"QQQ authorized",live.allowed.value);
 console.table(live.prices.map(({symbol,listed,price,error,ledger})=>({symbol,listed,quoted:!!price,error,ledger})));
 const r=await fetch("https://splitproof.cc/api/pilot?day="+firstDay,{signal:AbortSignal.timeout(25000)});
 assert(r.ok,"Session log unavailable");
 const doc=await r.json();
 const day=await verifyDay(doc);
 console.log("Signed pilot · "+sessionSummary(day,doc.issuedAt,Math.floor(Date.now()/1000)));
 if(process.argv.includes("--require-close"))assert(day.archived,"Signed close pending");
}
