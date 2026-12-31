import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {authentic} from "./src/verify-report.ts";
import {clock,validStudy,validCoverage,recovery} from "./src/exit-model.ts";
const pools=JSON.parse(await readFile(new URL("./public/spy-trades.json",import.meta.url)));
const legs=pools.flatMap(p=>p.trades);
assert.equal(new Set(pools.map(p=>p.pool)).size,5);
assert(pools.every(p=>p.symbol==="SPY"&&!p.truncated&&p.count===p.trades.length));
assert.equal(legs.length,573);assert.equal(new Set(legs.map(t=>t.id)).size,573);
assert(legs.every(t=>t.at>="2026-12-01"&&t.at<"2026-12-31"));
assert.equal(new Set(legs.map(t=>t.at.slice(0,10))).size,29);
assert.equal(legs.reduce((a,t)=>a+BigInt(t.qty.replace(".","")),0n),250969n);
console.log("Archive checked: 573 legs, 29 days, 0.0250969 SPY.");
const base="https://splitproof.cc/api/markets";
const flags=process.argv.slice(2);
async function load(q){
 const r=await fetch(base+q,{signal:AbortSignal.timeout(95000)});
 assert(r.ok,"No report: "+r.status);
 return r.json();
}
async function verify(r){
 assert(await authentic(r),"Untrusted report");
 assert(r.issuedAt<=clock()+10,"Future timestamp");
 if(r.kind==="daily-screen-v1"){
   assert.equal(r.day,new Date(r.issuedAt*1000).toISOString().slice(0,10));
   assert.equal(r.exits.length,3);
   assert(validCoverage(r.coverage));
   r.exits.forEach((x,i)=>assert(validStudy(x,["SPY","QQQ","NVDA"][i])));
   console.log("Verified daily archive",r.day);return;
 }
 assert(r.completed<=r.issuedAt&&r.issuedAt-r.completed<=10);
 if(r.kind==="listing-v1"){
   assert(validCoverage(r));
   console.log("Signed coverage",r.rows.length,"assets",r.pools.map(p=>p.ledger),"#104",r.rows.filter(s=>s.feeds[0]?.state==="104").length);
 }else{
   assert(validStudy(r,r.symbol));
   console.log("Signed",r.symbol,r.reason??(clock()-r.started>=60||clock()-r.ref.at>=300?"historical":"at scan time"));
   console.table(r.sales.map(s=>({usd:s.usd,units:s.units,state:s.state,out:s.out,uncoveredAt70:recovery(s,70)?.shortfall??null})));
 }
}
if(flags[0]==="--offline"){console.log("Offline trade checks only.")}
else if(flags.length)for(const f of flags)await verify(JSON.parse(await readFile(f)));
else for(const q of ["","?asset=SPY","?asset=QQQ","?asset=NVDA"])await verify(await load(q));
