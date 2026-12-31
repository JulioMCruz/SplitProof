import { test } from "node:test";
import assert from "node:assert/strict";
import { SplitProof as sdk } from "@splitproof/sdk";
import early from "@splitproof/sdk/sample" with {type:"json"};
import later from "@splitproof/sdk/later" with {type:"json"};
const request = { asset:"SPY", collateralUSD:50, requestedLoan:"4", slippageBps:500, delaySeconds:0 };
const replay = (args={}, report=later) => sdk.replayLiquidation({...request,...args}, report);

test("two signed snapshots, same request, distinct execution boundaries",async()=>{
  for(const [source,mild,severe,verdict] of [[early,"4.1165883","4.0732558","PASS"],[later,"4.0324475","3.9900007","REJECT"]]){
    const zero=await replay({slippageBps:0},source);
    assert.equal(zero.maximumCredit,zero.baseLimit);
    assert.equal(zero.scenario.signed,false);
    const a=await replay({},source),b=await replay({slippageBps:600},source);
    assert.deepEqual([a.maximumCredit,a.decision,b.maximumCredit,b.decision],[mild,"PASS",severe,verdict]);
    assert.equal(b.shortfallUSD,"0.0000000");
    assert.deepEqual(b.report,source);
    assert.equal((await replay({existingDebt:4,requestedLoan:1},source)).decision,"REJECT");
  }
  assert.equal((await replay({slippageBps:2000})).shortfallUSD,"0.2269496");
  assert.equal((await replay({requestedLoan:"4.0324475"})).decision,"PASS");
  assert.equal((await replay({requestedLoan:"4.0324476"})).decision,"REJECT");
});
test("freshness at execution, signature and live clock cannot be bypassed",async()=>{
  const left=later.started+60-later.issuedAt;
  assert.equal((await replay({delaySeconds:left-1})).decision,"PASS");
  for(const delaySeconds of [left,300]){
    const held=await replay({delaySeconds});
    assert.deepEqual([held.decision,held.reason,held.availableCredit,held.netUSD],["HOLD","EXPIRED",null,null]);
  }
  assert.equal((await replay({}, {...later,started:later.started-1})).reason,"INVALID_REPORT");
  const saved=structuredClone(later),input={...request};
  const response=sdk.replayLiquidation(input,saved);
  saved.sales[1].out="99";input.slippageBps=0;
  assert.equal((await response).maximumCredit,"4.0324475");
  const old=Date.now;
  try {
    Date.now=()=>1000*(later.started+58);
    assert.equal((await sdk.liquidate({...request,delaySeconds:2},later)).reason,"EXPIRED");
  }finally{Date.now=old}
});
test("charges and USDC discount round down, losses cannot create credit",async()=>{
  for(const change of [{slippageBps:10000},{depegBps:10000},{feeUSD:"8"}]){
    const r=await replay(change);
    assert.deepEqual([r.maximumCredit,r.netUSD,r.shortfallUSD],["0.0000000","0.0000000","4.0000000"]);
  }
  assert.equal((await replay({depegBps:100,feeUSD:"0.1"})).netUSD,"4.3356923");
  for(const bad of [{slippageBps:-1},{slippageBps:10001},{delaySeconds:1.1},{delaySeconds:86401},
    {delaySeconds:null},{depegBps:NaN},{feeUSD:"0.00000001"},{feeUSD:-1}]) await assert.rejects(replay(bad));
});
