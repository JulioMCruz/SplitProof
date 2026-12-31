import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayPool,type PoolRun} from "./qqq-receipts.ts";
import {xdr} from "@stellar/stellar-sdk";

const sample=():PoolRun=>JSON.parse(readFileSync(new URL("../public/qqq-pool.json",import.meta.url),"utf8"));
test("same QQQ borrower can repay during a stale price, then draw again",()=>{
  const {rows,expiry,recovery}=replayPool(sample());
  const [base,large,draw,reset,blocked,paid,resumed]=rows;
  assert.equal(large.accepted,false);
  assert.equal(large.debtShares,base.debtShares);
  assert.deepEqual([draw,blocked,resumed].map(r=>r.amount),[35000,35000,35000]);
  assert.deepEqual([draw,blocked,resumed].map(r=>r.accepted),[true,false,true]);
  assert.equal(draw.balance,165924.18);
  assert.equal(reset.balance,base.balance);
  assert.equal(blocked.balance,reset.balance);
  assert.equal(blocked.debtShares,reset.debtShares);
  assert(blocked.time>=expiry && paid.time>blocked.time && paid.price===0);
  assert.equal(paid.balance,130824.18);
  assert(BigInt(paid.debtShares)<BigInt(blocked.debtShares));
  assert.equal(resumed.balance,165824.18);
  assert.equal(recovery,resumed.time-blocked.time);
});
test("reject different code, a duplicate transaction, missing steps or a changed signed feed value",()=>{
  for(const mutate of [
    (r:PoolRun)=>{r.digest="0".repeat(64)},
    (r:PoolRun)=>{r.steps[8].hash=r.steps[7].hash},
    (r:PoolRun)=>{r.steps.splice(9,1)},
    (r:PoolRun)=>{r.steps[9].time--},
    (r:PoolRun)=>{r.posts[1].price="1"},
    (r:PoolRun)=>{r.posts[0].timestamp+=100},
    (r:PoolRun)=>{r.posts.reverse()},
    (r:PoolRun)=>{r.steps[9].preimage=r.steps[7].preimage},
  ]){
    const r=sample(); mutate(r);assert.throws(()=>replayPool(r));
  }
});
test("a return value without corresponding Blend events cannot evidence a draw or repayment",()=>{
  for(const i of [4,7,8,10,11]){
    const r=sample();
    const step=r.steps[i];
    const pre=xdr.InvokeHostFunctionSuccessPreImage.fromXDR(step.preimage,"base64");
    step.preimage=new xdr.InvokeHostFunctionSuccessPreImage({returnValue:pre.returnValue,events:[]}).toXDR("base64");
    assert.throws(()=>replayPool(r));
  }
});
