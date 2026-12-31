// Public, read-only. Replay at the first block after the issuer's effective time
// and independently reconcile the same reducer against current contract storage.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import book from "./src/qqq-book.json" with {type:"json"};
import history from "./src/qqq-history.json" with {type:"json"};
import {debtAt,replayDebt} from "./src/debt-window.ts";
const market="0x9d53d5e3bd5e8d4cbfa6db1ca238aea02e651010",creation=118436360;
const change=history.chain.events.at(-1),cutoff=143745261;
const topics={
  "0x570954540bed6b1304a87dfe815a5eda4a648f7097a16240dcd85c9b5fd42a43": "Borrow",
  "0x52acb05cebbd3cd39715469f22afbf5a17496295ef3bc9bb5944056c63ccaa09": "Repay",
  "0x9d9bd501d0657d7dfe415f779a620a62b78bc508ddc0891fbbd8b7ac0f8fce87": "AccrueInterest",
  "0xa4946ede45d0c6f06a0f5ce92c9ad3b4751452d2fe0e25010783bcab57a67e41": "Liquidate",
  "0xac4b2400f169220b0c0afdde7a0b32e775ba727ea1cb30b35f935cdaab8683ac": "CreateMarket"
};
const hex=n=>"0x"+n.toString(16);
const words=data=>data.slice(2).match(/.{64}/g).map(x=>String(BigInt("0x"+x)));
const file=new URL("./public/qqq-debt.json",import.meta.url);
async function rpc(method,params){
  for(let i=0;i<4;i++){
    const response=await fetch("https://rpc.mainnet.chain.robinhood.com",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(20000)});
    if(response.status===429){await delay(1800*(i+1));continue}
    assert(response.ok);
    const result=await response.json();
    if(result.error?.code===429){await delay(1800*(i+1));continue}
    assert(result.result,method);
    return result.result;
  }
  throw Error("RPC rate limit");
}
const block=height=>rpc("eth_getBlockByNumber",[hex(height),false]);
const logs=(from,to,address,filters)=>rpc("eth_getLogs",[{address,fromBlock:hex(from),toBlock:hex(to),topics:filters}]);
async function collect(){
  assert.equal(Number(await rpc("eth_chainId",[])),4663);
  const [prev,head]=await Promise.all([block(cutoff-1),block(cutoff)]);
  assert(head.parentHash===prev.hash&&Number(head.number)===cutoff&&Number(prev.timestamp)<change.effective&&Number(head.timestamp)>=change.effective);
  const updates=await logs(change.block,cutoff,book.collateral,[[
    "0x2205df4534432b2f60654a3fdb48737ffdaf3e9edb1a498bd985bc026b15b055",
    "0x883856335ba5f60c18b9817c4505d3c7d3f6223dcf39516b30c508c46a5e1cad"]]);
  assert(updates.length===1&&!updates[0].removed&&updates[0].transactionHash===change.tx);
  assert.deepEqual(words(updates[0].data),[change.before,change.after,String(change.effective)]);
  let origin=false;
  const events=[];
  const latest=await rpc("eth_blockNumber",[]);
  const live=words(await rpc("eth_call",[{to:market,data:"0x5c60e39a"+book.marketId.slice(2)},latest]));
  for(let from=creation;from<=Number(latest);from+=9200000){
    const to=Math.min(Number(latest),from+9199999);
    const list=await logs(from,to,market,[null,book.marketId]);
    for(const row of list){
      const kind=topics[row.topics[0]];
      if(!kind)continue;
      const values=words(row.data);
      assert(kind&&!row.removed&&row.address.toLowerCase()===market&&row.topics[1]===book.marketId);
      if(kind==="CreateMarket"){
        assert(!origin&&Number(row.blockNumber)===creation);
        assert.deepEqual(values.slice(0,3).map(BigInt),[book.loan,book.collateral,book.oracle].map(BigInt));
        origin=true;
      }else events.push({block:Number(row.blockNumber),index:Number(row.logIndex),tx:row.transactionHash,
        kind,args:kind==="Borrow"?values.slice(1):values});
    }
  }
  assert(origin);
  const check=debtAt(events,Number(latest));
  assert.equal(check.assets,live[2]);assert.equal(check.shares,live[3]);
  assert.equal(debtAt(events,Number(book.block)).shares,book.totalBorrowShares);
  console.log("Market debt and shares matched on chain at block",check.block);
  return {chain:4663,market,marketId:book.marketId,change,blockHash:head.hash,
    events:events.filter(r=>r.block<=cutoff)};
}

const saved=JSON.parse(await readFile(file));
const at=await replayDebt(await readFile(file));
assert.equal(at.assets,"292289186766");assert.equal(at.shares,"291480930685201730");assert.equal(at.count,607);
assert.deepEqual(saved.change,change);assert.equal(saved.marketId,book.marketId);
if(!process.argv.includes("--offline"))assert.deepEqual(await collect(),saved);
console.log("QQQ adjustment on Robinhood Chain",at);
