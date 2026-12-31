import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {bestRoute,quantity,recovery,hold,validStudy,validCoverage,cashIssuer,routeQuery,type Study,type Coverage} from "./exit-model.ts";
import {STOCK_ISSUER} from "./issuers.ts";
import {markets,record} from "./desk-api.ts";

const saved=JSON.parse(readFileSync(new URL("../public/desk-snapshot.json",import.meta.url),"utf8")) as {coverage:Coverage;exits:Study[]};
const [spy,qqq]=saved.exits;
const path={source_asset_code:"SPY",source_asset_issuer:STOCK_ISSUER,source_amount:"0.1000000",
 destination_asset_code:"USDC",destination_asset_issuer:cashIssuer,destination_amount:"4.1000001",path:[]};
test("all 47 contracts and both pools are pinned and the sample can be reproduced",()=>{
 assert(validCoverage(saved.coverage));assert(validStudy(spy,"SPY"));assert(validStudy(qqq,"QQQ"));
 assert(!validCoverage({...saved.coverage,rows:saved.coverage.rows.slice(1)}));
 assert(!validStudy(spy,"QQQ"));
 assert(!validStudy({...spy,sales:spy.sales.with(2,spy.sales[0])},"SPY"));
 assert(!validStudy({...spy,id:qqq.id},"SPY"));
});
test("sell exactly the floor in seven decimals and choose the best returned USDC amount",()=>{
 assert.equal(quantity(10,"3"),"3.3333333");
 assert.throws(()=>quantity(7,"1"));assert.throws(()=>quantity(100,"0"));
 assert.equal(bestRoute([path,{...path,destination_amount:"11.0000000"}],"SPY","0.1000000").out,"11.0000000");
 assert.throws(()=>routeQuery("BAD","1"));
});
test("reject a substituted issuer, ticker or sale size",()=>{
 for(const change of [{destination_asset_issuer:STOCK_ISSUER},{source_asset_issuer:cashIssuer},
  {source_asset_code:"QQQ"},{destination_asset_code:"EURC"},{source_amount:"0.1000001"},{destination_amount:"-1"}]){
    assert.throws(()=>bestRoute([{...path,...change}],"SPY","0.1000000"));
 }
});
test("missing quotes and unavailable reads are never treated as zero recovery",()=>{
 assert.equal(bestRoute([],"SPY","0.1000000").state,"no-route");
 for(const state of ["unavailable","no-route"] as const)assert.equal(recovery({...spy.sales[1],state,out:null},70),null);
 const r=recovery({...spy.sales[1],state:"route",out:"4.7697805"},70);
 assert.deepEqual(r,{debt:35,shortfall:30.2302195,percent:13.62});
 assert.equal(recovery({...spy.sales[1],out:"40.00"},70)?.shortfall,0);
 assert.throws(()=>recovery(spy.sales[1],0));
});
test("stop on stale, future, divergent, halted or scheduled external quotes",()=>{
 const ref=spy.ref!,at=ref.at,c=spy.count!;
 assert.equal(hold(ref,c,at+299),null);
 for(const time of [at+300,at-6])assert(hold(ref,c,time));
 assert(hold(null,c,at));assert(hold(ref,null,at));
 assert(hold({...ref,bid:"2"},c,at));assert(hold({...ref,halted:true},c,at));
 assert(hold(ref,{...c,next:"123"},at));
});
test("no open proxy or unsigned archive writes",async()=>{
 for(const q of ["?asset=AAA","?asset=QQQ&amount=10","?asset=SPY&asset=AMD","?day=../private","?url=example"]){
   assert.equal((await markets(new Request("https://example.test/"+q))).status,400);
 }
 assert.equal((await record(new Request("https://example.test/"))).status,401);
});
