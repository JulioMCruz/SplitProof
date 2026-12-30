import {test} from "node:test";
import assert from "node:assert/strict";
import {summarizePositions} from "./positions.ts";
import sample from "./market-snapshot.json" with {type:"json"};
import saved from "./market-positions.json" with {type:"json"};
const marketId=sample.rows[0].loans[0].marketId;
const borrower=(addr:string,shares:string)=>({chain_id:4663,market_id:marketId,borrower_address:"0x"+addr.repeat(40),borrow_shares:shares});
const page={cursor:null,last_indexed_block:"123",data:[borrower("a","100"),borrower("b","200")]};
test("active positions counted once, share concentration computed with integers",()=>{
  const ids=new Set<string>();
  const q=summarizePositions(page,marketId,ids);
  assert.equal(q.positions,2);
  assert.equal(q.topShareBps,6666);
  assert.equal(summarizePositions({...page,data:[]},marketId).topShareBps,null);
  summarizePositions(page,marketId,ids);
  assert.equal(ids.size,2);
  assert.ok(!JSON.stringify(q).includes("borrower_address"));
});
test("ignore no pages and reject mixed chains, duplicate addresses and missing debt",()=>{
  for(const bad of [{cursor:"next"},{last_indexed_block:"0"},{data:[borrower("a","1"),borrower("A","2")]},
    {data:[borrower("b","0")]},{data:[{...page.data[0],chain_id:1}]},{data:[{...page.data[1],market_id:"other"}]}])
    assert.throws(()=>summarizePositions({...page,...bad},marketId));
});
test("market snapshots cover identical IDs at separately disclosed times",()=>{
  assert.equal(saved.usdAsOf,sample.until);
  const rows=saved.rows.flatMap(r=>r.markets);
  assert.deepEqual(rows.map(r=>r.marketId).sort(),sample.rows.flatMap(s=>s.loans.map(r=>r.marketId)).sort());
  assert.equal(rows.length,saved.markets);
  assert.equal(rows.reduce((n,m)=>n+m.positions,0),saved.positions);
  assert.ok(saved.addresses>0 && saved.addresses<=saved.positions);
  assert.equal(saved.rows[0].symbol,"QQQ");
});
