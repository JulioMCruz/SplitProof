// Re-fetch the frozen window while intraday and testnet history are retained.
// No signing, wallet or external API keys. Write only to a new comparison file.
import { Address, TransactionBuilder, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import { writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { STOCKS, LIVE, REGISTRY, ROBINHOOD_RPC } from "./src/stocks.ts";
const { origin, stellar } = STOCKS.find(s => s.symbol === "QQQ");
const reporter = "GCICOB2JCEOIYFGDLYZBOMVKOI57DZXH7ANUSIZAK2ZDYZX6F6SE7MMW";
const start = Date.parse("2026-12-28T19:30Z")/1000, end = start + 48*3600;
const tick = s => Date.parse(s)/1000;
async function fetchJSON(url, payload) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url,{signal:AbortSignal.timeout(30000),
      headers:{"user-agent":"splitproof","content-type":"application/json"},
      ...(payload ? {method:"POST",body:JSON.stringify(payload)} : {})});
    if (response.status === 429 && attempt < 4) { await pause(5000*(attempt+1)); continue; }
    if (!response.ok) throw new Error(response.status+" "+url);
    const data=await response.json();
    if (data.error?.code === 429 && attempt < 4) { await pause(5000*(attempt+1)); continue; }
    if (data.error) throw new Error(JSON.stringify(data.error));
    return data;
  }
}
async function rpc(url, method, params) {
  return (await fetchJSON(url,{method,params,id:1,jsonrpc:"2.0"})).result;
}
async function bars(interval, from, until, field) {
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/QQQ?period1="+from+"&period2="+until+
    "&interval="+interval+"&includePrePost=false&events=div%2Csplits";
  const {chart} = await fetchJSON(url);
  const item = chart.result[0];
  assert.equal(item.meta.symbol,"QQQ");
  assert.equal(item.meta.currency,"USD");
  assert.equal(Object.keys(item.events?.splits ?? {}).length,0);
  const series = item.indicators.quote[0][field];
  const rows = item.timestamp.flatMap((t,i) => t >= from && t < until && t%60===0 && series[i]>0 ?
    [[t,Math.round(series[i]*1000000)]] : []);
  assert(rows.length>0);
  console.log(interval,rows.length,new Date(rows[0][0]*1000),new Date(rows.at(-1)[0]*1000));
  return {url,field,raw:item.timestamp.length,rows};
}
async function reports() {
  const list=[];
  let cursor=(6527100n<<32n).toString();
  for (;;) {
    const url="https://horizon-testnet.stellar.org/accounts/"+reporter+"/transactions?order=desc&limit=200&cursor="+cursor;
    const tx=(await fetchJSON(url))._embedded.records;
    assert(tx.length);
    for (const r of tx) {
      if (!r.successful || tick(r.created_at)>=end) continue;
      const signed=TransactionBuilder.fromXDR(r.envelope_xdr,Networks.TESTNET);
      for(const op of signed.operations) {
        if (op.func?.type!=="hostFunctionTypeInvokeContract") continue;
        const call=op.func.invokeContract;
        if (Address.fromScAddress(call.contractAddress).toString()!==REGISTRY || String(call.functionName)!=="report") continue;
        const hit=scValToNative(call.args[1]).find(row=>row.token===stellar);
        if (!hit) continue;
        const c=hit.count;
        assert.equal(c.origin.toLowerCase(),("eip155:4663/erc20:"+origin).toLowerCase());
        assert.equal(c.before,c.after);
        list.push({time:tick(r.created_at),ledger:r.ledger,tx:r.hash,count:String(c.before),effective:Number(c.effective_at)});
      }
    }
    if (tick(tx.at(-1).created_at)<start && list.some(t=>t.time<=start)) break;
    cursor=tx.at(-1).paging_token;
    assert(tick(tx.at(-1).created_at)>start-86400);
  }
  const ordered=list.reverse();
  return ordered.slice(ordered.findLastIndex(x=>x.time<=start));
}
async function prices() {
  const list=[];
  for(let first=6490000;first<6527100;first+=9000) {
    const last=Math.min(6527100,first+9000);
    const q=await rpc("https://soroban-testnet.stellar.org","getEvents",{
      startLedger:first,endLedger:last,filters:[{type:"contract",contractIds:[LIVE.feed],
      topics:[["posted","QQQ"].map(s=>xdr.ScVal.scvSymbol(s).toXDR("base64"))]}],pagination:{limit:1000}});
    assert(q.events.length<1000 && q.latestLedger>=last-1);
    for(const e of q.events) {
      const {price,timestamp}=scValToNative(xdr.ScVal.fromXDR(e.value,"base64"));
      if (tick(e.ledgerClosedAt)>=end) continue;
      assert.equal(e.contractId,LIVE.feed);
      list.push({time:tick(e.ledgerClosedAt),ledger:e.ledger,tx:e.txHash,price:Number(price),asOf:Number(timestamp)});
    }
  }
  const before=list.findLastIndex(p=>p.time<=start);
  assert(before>=0);
  return list.slice(before);
}
async function updates() {
  const result=[];
  // ERC-8056 UIMultiplierUpdated and UIMultiplierUpdateCancelled.
  const topics=["0x2205df4534432b2f60654a3fdb48737ffdaf3e9edb1a498bd985bc026b15b055",
    "0x883856335ba5f60c18b9817c4505d3c7d3f6223dcf39516b30c508c46a5e1cad"];
  assert.equal(Number(await rpc(ROBINHOOD_RPC,"eth_chainId",[])),4663);
  const hex=n=>"0x"+n.toString(16);
  for (let low=50000000;low<=150004199;low+=9900000) {
    for (const topic of topics) {
      await pause(480);
      const events=await rpc(ROBINHOOD_RPC,"eth_getLogs",[{address:origin,fromBlock:hex(low),
        toBlock:hex(Math.min(150004199,low+9899999)),topics:[topic]}]);
      for (const e of events) {
        assert(!e.removed && e.address.toLowerCase()===origin.toLowerCase());
        assert.equal(topic,topics[0],"Cancellation requires a different replay");
        assert.equal(e.data.length,194);
        const [before,after,effective]=e.data.slice(2).match(/.{64}/g).map(v=>BigInt("0x"+v));
        result.push({tx:e.transactionHash,block:Number(e.blockNumber),announced:Number(e.blockTimestamp),
          before:String(before),after:String(after),effective:Number(effective)});
      }
    }
  }
  const bounds=await Promise.all([50000000,150004199].map(async block=>Number((await rpc(ROBINHOOD_RPC,"eth_getBlockByNumber",[hex(block),false])).timestamp)));
  assert(bounds[0]<tick("2026-09-01T00:00Z") && bounds[1]>=end);
  return {bounds,events:result};
}
const hourly=await bars("1h",tick("2026-09-01T00:00Z"),tick("2026-12-30T00:00Z"),"open");
const minutes=await bars("1m",start,end,"close");
const counts=await reports(), feed=await prices();
console.log("counts,prices",counts.length,feed.length);
const chain=await updates();
const snapshot={start,end,origin,stellar,registry:REGISTRY,feedContract:LIVE.feed,reporter,chain,counts,feed,hourly,minutes};
await writeFile(process.argv[2] ?? "qqq-comparison.json", JSON.stringify(snapshot)+"\n",{flag:"wx"});
console.log("Wrote new comparison", chain.events.length, "count events");
