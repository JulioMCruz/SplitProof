// A second observation of the 25 markets in the frozen USD snapshot.
// Read public Morpho records. No borrower addresses are written to the output.
import assert from "node:assert/strict";
import {setTimeout as wait} from "node:timers/promises";
import sample from "./src/market-snapshot.json" with {type:"json"};

import {root as source,summarizePositions} from "./src/positions.ts";
const since=new Date().toISOString();
const rows=[],all=new Set(),ids=new Set();
let positions=0;
async function read(url){
  for(let attempt=1;attempt<=4;attempt++){
    const r=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:"error"});
    if (r.ok) return r.json();
    if ((r.status!==429 && r.status<500)||attempt===4)throw Error("Morpho "+r.status+" "+url.split("?")[0]);
    await wait(attempt*1500);
  }
}
assert.equal(sample.chainId,4663);
for(const asset of sample.rows){
  const wallets=new Set(),markets=[];
  for(const {marketId} of asset.loans){
    assert(/^0x[0-9a-f]{64}$/.test(marketId)&&!ids.has(marketId));
    ids.add(marketId);
    const url=source+sample.chainId+":"+marketId;
    const market=(await read(url)).data;
    assert.equal(market.market_id,marketId);
    assert.equal(market.chain_id,sample.chainId);
    assert.equal(market.collateral_token.toLowerCase(),asset.origin.toLowerCase());
    const page=await read(url+"/borrow-positions?limit=1000");
    const result=summarizePositions(page,marketId,wallets,all);
    positions+=result.positions;
    markets.push(result);
    await wait(110);
  }
  rows.push({symbol:asset.symbol,addresses:wallets.size,positions:markets.reduce((s,m)=>s+m.positions,0),markets});
}
assert.equal(ids.size,sample.summary.markets);
console.log(JSON.stringify({source,chainId:sample.chainId,usdAsOf:sample.until,since,until:new Date().toISOString(),
  markets:ids.size,addresses:all.size,positions,rows},null,2));
