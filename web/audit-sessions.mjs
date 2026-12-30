// Public, read-only rolling monitor. Measure signed QQQ price cadence, separate
// from count freshness. Never assume a scheduled run delivered a new quote.
import {xdr,scValToNative} from "@stellar/stellar-sdk";
import {writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {LIVE} from "./src/stocks.ts";
const rpc=async(method,params)=>{
  const r=await fetch("https://soroban-testnet.stellar.org",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",method,params,id:1}),signal:AbortSignal.timeout(18000)});
  const j=await r.json();assert(r.ok&&j.result);return j.result;
};
const {sequence,closeTime}=await rpc("getLatestLedger",{});
const end=Math.floor(Number(closeTime)/60)*60;
const from=Math.floor(end/86400)*86400-4*86400;
const {oldestLedger}=await rpc("getHealth",{});
const events=[];
for(let start=Math.max(oldestLedger,sequence-92000);start<sequence;start+=9000){
  const q=await rpc("getEvents",{startLedger:start,endLedger:Math.min(start+9000,sequence),filters:[
    {type:"contract",contractIds:[LIVE.feed],topics:[["posted","QQQ"].map(x=>xdr.ScVal.scvSymbol(x).toXDR("base64"))]}
  ],pagination:{limit:1000}});
  assert(q.events.length<1000);
  for(const e of q.events){
    const {timestamp,price}=scValToNative(xdr.ScVal.fromXDR(e.value,"base64"));
    const time=Date.parse(e.ledgerClosedAt)/1000;
    assert(e.contractId===LIVE.feed&&Number(timestamp)<=time&&price>0n);
    events.push({time,asOf:Number(timestamp),price:Number(price)/1e7,tx:e.txHash});
  }
}
assert(events.length);
events.sort((a,b)=>a.time-b.time);
const url="https://query1.finance.yahoo.com/v8/finance/chart/QQQ?period1="+from+"&period2="+end+"&interval=1m&includePrePost=false&events=splits";
const y=await fetch(url,{headers:{"user-agent":"splitproof"},signal:AbortSignal.timeout(20000)});
assert(y.ok);
const item=(await y.json()).chart.result[0];
assert(item.meta.symbol==="QQQ"&&item.meta.currency==="USD"&&!Object.keys(item.events?.splits??{}).length);
const days={};
for(const [i,t] of item.timestamp.entries()){
  const close=item.indicators.quote[0].close[i];
  if(!close||t%60||t+60>end||t<from) continue;
  const day=new Date(t*1000).toISOString().slice(0,10);
  const row=days[day]??={minutes:0,eligible:0,withinFive:0,above50bps:0,absBps:0,posts:new Set()};
  row.minutes++;
  const p=events.findLast(x=>x.time<=t+60);
  if(!p||t+60-p.asOf>86400)continue;
  const gap=Math.abs(p.price/close-1)*10000;
  row.absBps+=gap;row.above50bps+=Number(gap>50);row.eligible++;
  row.posts.add(p.tx);row.withinFive+=Number(t+60-p.asOf<=300);
}
for(const day of Object.values(days)){
  day.meanBps=day.eligible?day.absBps/day.eligible:null;delete day.absBps;
  day.distinctPrices=day.posts.size;delete day.posts;
}
assert(Object.keys(days).length);
console.log(JSON.stringify({end,days},null,2));
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify({end,days,url,events},null,2)+"\n",{flag:"wx"});
