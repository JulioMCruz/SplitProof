import test from "node:test";
import assert from "node:assert/strict";
import {SplitProof} from "@splitproof/sdk";
import sample from "@splitproof/sdk/sample" with {type:"json"};
import later from "@splitproof/sdk/later" with {type:"json"};
const q={asset:"SPY",loanA:"4",loanB:"4",slippageBps:500,delaySeconds:0};
const run=(extra={},report=sample)=>SplitProof.replayExits({...q,...extra},report);

test("two passes compete for one exit, signed quote exactly doubles SPY quantity",async()=>{
  const x=await run();
  assert.deepEqual([x.decision,x.reason,x.verified],["REJECT","SHARED_LIMIT",true]);
  assert.deepEqual(x.comparison,{
    lot:"0.0682540",combinedLot:"0.1365080",singleUSDC:"4.8147232",combinedUSDC:"5.0711850",
    naiveUSDC:"9.6294464",quotedGapUSD:"2.9288150",singleLimit:"4.1165883",
    sharedLimit:"4.3358631",remainingForB:"0.3358631",splitDecisions:["PASS","PASS"],routeSkewSeconds:0
  });
  assert.equal((await run({loanB:"0.3358631"})).decision,"PASS");
  assert.equal((await run({loanB:"0.3358632"})).decision,"REJECT");
  assert.equal((await run({loanA:"0.3358631",loanB:"4"})).decision,"PASS");
  assert.equal((await run({loanA:"4.2",loanB:"0.1"})).reason,"INDIVIDUAL_LIMIT");
});
test("never substitute rounded, unsigned, expired or unavailable routes",async()=>{
  assert.equal((await run({},later)).reason,"LOT_MISMATCH");
  assert.equal((await run({}, {...sample,pair:sample.sales[2]})).reason,"INVALID_REPORT");
  const expired=await run({delaySeconds:60});
  assert.deepEqual([expired.decision,expired.reason,expired.comparison],["HOLD","EXPIRED",null]);
  for(const bad of [{loanA:0},{loanB:"0.00000001"},{delaySeconds:-1},{slippageBps:10001}])
    await assert.rejects(run(bad));
});
test("live pair reads one signed snapshot, never the caller's loan amounts",async t=>{
  t.mock.timers.enable({apis:["Date"],now:sample.issuedAt*1000});
  const read=t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(url,"https://splitproof.cc/api/markets?asset=SPY");
    return Response.json(sample);
  });
  const x=await SplitProof.compareExits(q);
  assert.equal(read.mock.callCount(),1);
  assert.equal(x.reason,"SHARED_LIMIT");
  t.mock.timers.tick(60000);
  assert.equal((await SplitProof.compareExits(q,sample)).reason,"EXPIRED");
});
