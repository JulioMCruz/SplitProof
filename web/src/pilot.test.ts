import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createHash} from "node:crypto";
import {seal} from "./sign-report.ts";
import {authentic} from "./verify-report.ts";
import {replayPosition,symbols} from "./replay-position.ts";
import {risk} from "./risk.ts";
import {now} from "./pool-quote.ts";
import {append,metrics,opening,sessions,slot,type Point,type Log} from "./pilot-metrics.ts";
import {tick} from "./pilot.ts";

const pair=generateKeyPairSync("ed25519");
const secret=pair.privateKey.export({format:"der",type:"pkcs8"}).toString("base64");
const pub=pair.publicKey.export({format:"der",type:"spki"});
const key={algorithm:"Ed25519",keyId:createHash("sha256").update(pub).digest("hex"),spki:pub.toString("base64")};
test("Ed25519 covers every field and accepts reordering only",async()=>{
  const r=seal({state:"hold",reading:{price:"2",count:4}},secret,key);
  assert(await authentic(Object.fromEntries(Object.entries(r).reverse()),key));
  assert(!await authentic({...r,state:"estimate"},key));
  assert(!await authentic({...r,reading:{price:"2",count:3}},key));
  assert(!await authentic(r));
  assert.throws(()=>seal({},secret));
});
test("frozen captures reconcile debts and include no wallet identifiers",()=>{
  for(const symbol of symbols){
    const c=replayPosition(symbol)!.source;
    assert(!JSON.stringify(c).includes("borrower"));
    const den=BigInt(c.totalBorrowShares)+1000000n;
    const owed=(BigInt(c.borrowShares)*(BigInt(c.totalBorrowAssets)+1n)+den-1n)/den;
    assert.equal(owed,BigInt(c.debtUnits));
    assert.equal(owed,BigInt(c.borrowAssets));
  }
});
test("a $50k request changes outcome for QQQ and SPY but NVDA already fits",()=>{
  assert.deepEqual(symbols.map(s=>replayPosition(s)!.historical.within),[false,true,false]);
  assert(symbols.every(s=>replayPosition(s)!.stress.staleWithin));
  assert(symbols.every(s=>replayPosition(s)!.stress.policy==="hold"));
  assert.equal(replayPosition("QQQ")!.historical.availableCents,"3890586");
  assert.equal(replayPosition("SNDK"),null);
});
test("production scenario uses the frozen amounts and the strict price deadline",async()=>{
  const t=now(),count={now:10n**18n,next:10n**18n,effectiveAt:0};
  const r=await risk(new Request("https://splitproof.cc/api/risk?asset=QQQ&case=morpho"),
    async()=>({symbol:"QQQ",origin:count,copy:{...count,checkedAt:t},price:6000000000n,priceAt:t-300,observed:t}));
  const j=await r.json();
  assert.equal(j.inputs.debt,"130924.18");assert.equal(j.comparison.requestedCents,"5000000");assert.equal(j.state,"hold");
});
test("no position for an unsupported symbol or second case",async()=>{
  for(const q of ["asset=NET&case=morpho","asset=QQQ&case=morpho&case=x"]){
    assert.equal((await risk(new Request("https://splitproof.cc/api/risk?"+q))).status,400);
  }
});
const start=opening(sessions[0]);
test("only five full sessions with no holiday, after-hours or replay next year",()=>{
  for(const day of sessions){
    assert.equal(slot(opening(day)-1),null);assert.equal(slot(opening(day))!.minute,0);
    assert.equal(slot(opening(day)+23399)!.minute,389);assert.equal(slot(opening(day)+23400),null);
  }
  assert.equal(slot(opening("2027-01-01")),null);
  assert.equal(slot(opening("2028-01-04")),null);
  assert.equal(metrics({},opening("2027-01-08"),"QQQ").planned,1950);
});
const point=(minute:number,state:"hold"|"estimate"|"error"):Point=>({minute,time:start+minute*60,block:"1",blockTime:start+minute*60,
  rows:symbols.map(symbol=>({symbol,state,price:"10000000",priceAt:start,reference:"1"+"0".repeat(24),observed:start+minute*60,reason:"test",
   checkedAt:start,source:"1",registry:"1",availableCents:state==="estimate"?"5000000":null}))});
test("duplicate delivery cannot replace a hold",()=>{
  const log:Log={};
  assert(append(log,point(0,"hold")));assert.equal(append(log,point(0,"estimate")),false);
  assert.equal(log[0].rows[0].state,"hold");
});
test("a missing minute is unavailable. Read errors and preflight don't improve the rate",()=>{
  const m=metrics({[sessions[0]]:{0:point(0,"hold"),1:point(1,"estimate"),3:point(3,"error")},preflight:{0:point(0,"estimate")}},start+240,"QQQ");
  assert.deepEqual([m.availabilityPct,m.inBandHoldPct,m.missing,m.errors,m.p95Seconds,m.requestsAboveReference],[25,50,1,1,60,1]);
});
test("a gap in an incident interrupts timing. Unpaired readings have no error value",()=>{
  const p=point(0,"hold");p.rows[0].reference=null;
  const m=metrics({[sessions[0]]:{0:p}},start+120,"QQQ");
  assert.equal(m.interrupted,1);assert.equal(m.meanAbsoluteBps,null);assert.equal(m.p95Seconds,null);
});
test("no public request starts a sampling job",async()=>{
  assert.equal((await tick(new Request("https://splitproof.cc/api/pilot-tick"))).status,401);
});

import {sessionSummary,summarizeDay,archiveWindow,closeTime,verifyDay} from "./session.ts";
test("close retries after sampler grace within the Dec 31 cron window only",()=>{
  assert.deepEqual([119,120,3599,3600,86400].map(n=>archiveWindow(closeTime+n)),[false,true,true,false,false]);
  assert.throws(()=>summarizeDay([],closeTime,true));
  assert.equal(summarizeDay([],start-1,false).results[0].availabilityPct,null);
});
test("first day stays at 390 slots and includes gaps after later pilot sessions",()=>{
  const rows=Array.from({length:390},(_,i)=>point(i,i?"estimate":"hold"));
  const day=summarizeDay(rows,opening(sessions[4]),true);
  assert.equal(day.status,"Complete");
  assert.deepEqual(day.results.map(r=>[r.reads,r.estimated,r.p95Seconds]),symbols.map(()=>[390,389,60]));
  const partial=summarizeDay(rows.slice(1),closeTime+120,true);
  assert.equal(partial.status,"Ended with gaps");
  assert.equal(partial.results[0].missing,1);
  assert.equal(partial.results[0].availabilityPct,99.744);
});
test("reject duplicates, mismatched dates, incomplete symbol sets, future rows and unsigned logs",async()=>{
  const row=point(0,"hold");
  for(const rows of [[row,row],[point(-1,"error")],[point(390,"estimate")],[{...row,time:start-1}],
    [{...row,rows:row.rows.slice(1)}],[{...row,rows:[...row.rows].reverse()}]])
    assert.throws(()=>summarizeDay(rows,closeTime+120,true));
  assert.throws(()=>summarizeDay([row],start-1,false));
  await assert.rejects(verifyDay({kind:"pilot-log",date:sessions[0],rows:[]}));
});

test("curator distinguishes pending sessions, missed minutes and verifiable closes",()=>{
  const pending=summarizeDay([],start-1,false);
  assert.match(sessionSummary(pending,start-1,start),/No market minutes due/);
  assert.throws(()=>sessionSummary(pending,start-1,start+240));
  const day=summarizeDay([point(0,"hold"),point(1,"estimate"),point(3,"error")],start+240,false);
  const line=sessionSummary(day,start+240,start+250);
  for(const expected of ["1/4 eligible (25%)","1 missing","1 error","60s p95","1/2 in-band"])assert(line.includes(expected));
  const closed=summarizeDay([],closeTime+120,true);
  assert.match(sessionSummary(closed,closeTime+120,closeTime+86400),/Signed close · Ended with gaps/);
  assert.match(sessionSummary(summarizeDay([],closeTime,false),closeTime,closeTime+3),/Awaiting signed close/);
});

import {legacy,loadDay,record,type Storage} from "./pilot-store.ts";
test("immutable checkpoints retain legacy, retry the same minute, merge stale listings and preserve gaps",async()=>{
  const day=sessions[0],old=legacy(day);
  const files=new Map([[old,JSON.stringify({0:point(0,"hold")})]]);
  let fail=true,drop=false;
  const store:Storage={
    async read(k){return JSON.parse(files.get(k)??"null")},
    async keys(prefix){return [...files.keys()].filter(k=>k.startsWith(prefix)&&!drop)},
    async create(k,v){
      if(fail){fail=false;throw Error("transient")}
      if(files.has(k))throw Error("duplicate");
      files.set(k,v);
    }
  };
  assert.equal(await record(store,day,point(0,"estimate")),false);
  assert(await record(store,day,point(1,"hold")));
  assert.equal(await record(store,day,point(1,"estimate")),false);
  drop=true;
  assert(await record(store,day,point(3,"error")));
  drop=false;
  for(let m=4;m<65;m++)assert(await record(store,day,point(m,"estimate")));
  const log=await loadDay(store,day);
  assert.equal(log[1].rows[0].state,"hold");
  assert.equal(log[2],undefined);
  const result=summarizeDay(Object.values(log),start+65*60,false);
  assert.deepEqual([result.captured,result.recent,result.consecutive,result.reads],[60,60,62,64]);
  files.set([...files.keys()].at(-1)!,"{}");
  await assert.rejects(loadDay(store,day));
});

test("simultaneous writers have one winner, two missed minutes alert and the UTC clock covers 390 slots",async()=>{
  const day=sessions[0];
  const files=new Map<string,string>();
  const store:Storage={
    async read(k){return JSON.parse(files.get(k)??"null")},
    async keys(){return [...files.keys()]},
    async create(k,v){
      if(files.has(k))throw Error("conflict");
      files.set(k,v);
    }
  };
  const writes=await Promise.all([record(store,day,point(0,"hold")),record(store,day,point(0,"estimate"))]);
  assert.equal(writes.filter(Boolean).length,1);
  assert.equal(files.size,1);
  const log=await loadDay(store,day);
  const now=start+3*60;
  assert.match(sessionSummary(summarizeDay(Object.values(log),now,false),now,now),/Capture alert · 2/);
  const full:Point[]=[];
  for(let i=0;i<1440;i++){
    const current=slot(Date.parse(day+"T00:00:00Z")/1000+i*60);
    if(current)full.push(point(current.minute,"hold"));
  }
  const stats=summarizeDay(full,closeTime+120,true);
  assert.deepEqual([stats.reads,stats.consecutive,stats.capturePct,stats.results[0].estimated],[390,390,100,0]);
});
