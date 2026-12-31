import test from "node:test";
import assert from "node:assert/strict";
import {SplitProof} from "../../sdk/src/index.ts";
import later from "../../sdk/examples/spy-later.json" with {type:"json"};
import {units} from "./exit-model.ts";
import {requiredExit} from "./required-exit.ts";

test("smallest sufficient quote inverts slippage, USDC discount, fee and debt at seven decimals",async()=>{
  const input={asset:"SPY",collateralUSD:50,requestedLoan:35,slippageBps:500,delaySeconds:0} as const;
  const base=await SplitProof.replayLiquidation(input,later);
  assert.deepEqual(requiredExit(base),{minimum:"40.9356726",additional:"36.2193596"});
  for(const slippageBps of [0,500,600,9999])for(const depegBps of [0,125,9999]){
    const r=await SplitProof.replayLiquidation({...input,slippageBps,depegBps,feeUSD:"0.0300001",requestedLoan:"3.9999999",existingDebt:"1"},later);
    const target=requiredExit(r);
    assert(target&&typeof target==="object");
    const n=units(target.minimum);
    const fits=(q:bigint)=>(q*BigInt(10000-slippageBps)/10000n*BigInt(10000-depegBps)/10000n-300001n)*9n/10n>=49999999n;
    assert(fits(n));assert(!fits(n-1n));
  }
  assert.equal(requiredExit(await SplitProof.replayLiquidation({...input,delaySeconds:60},later)),null);
  assert.equal(requiredExit(await SplitProof.replayLiquidation({...input,existingDebt:1},later)),"ltv");
  assert.equal(requiredExit(await SplitProof.replayLiquidation({...input,slippageBps:10000},later)),"zero");
});
