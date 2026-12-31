import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {SplitProof} from "../sdk/src/index.ts";
import {adverseWasm,replayPolicy,verifyPolicy} from "./src/policy-receipts.ts";
const adverse=process.argv.includes("--adverse");
const run=JSON.parse(await readFile(new URL(adverse?"./public/pool-adverse.json":"./public/pool-policy.json",import.meta.url)));
assert.equal(run.digest===adverseWasm,adverse);
const {rows,pool,oracle,borrower}=await replayPolicy(run);
console.log("Pool",pool,"Oracle",oracle,"Administrator",borrower);
console.table(rows.map(({label,amount,result,limit,age})=>({label,amount,result,limit,age})));
if(adverse){
  const published=await readFile(new URL("./public/wasm/pool-policy-adverse.wasm",import.meta.url));
  assert.equal(createHash("sha256").update(published).digest("hex"),run.digest);
  const report=run.rounds[1].report;
  for(const i of [8,9,10,13]){
    const row=rows[i-3];
    const r=await SplitProof.replayLiquidation({
      asset:"SPY",collateralUSD:50,requestedLoan:row.amount.toFixed(7),
      existingDebt:row.before.toFixed(7),slippageBps:row.bps,
      delaySeconds:run.steps[i].time-report.issuedAt
    },report);
    assert.equal(r.decision,({ExitLimit:"REJECT",Lent:"PASS",Expired:"HOLD"})[row.result]);
    if(i!==13)assert.equal(r.maximumCredit,row.limit.toFixed(7));
    else assert.equal(r.reason,"EXPIRED");
    console.log(row.hash,row.bps,r.maximumCredit,r.decision);
  }
  console.log("SDK and Blend adverse decisions agree.");
}
if(process.argv.includes("--wasm")){
 const code=await readFile(adverse?"../target/adverse/pool_policy.wasm":"../target/wasm32v1-none/release/pool_policy.wasm");
 assert.equal(createHash("sha256").update(code).digest("hex"),run.digest);
 console.log("Policy stage WASM matches.");
}
if(!process.argv.includes("--offline"))console.log(await verifyPolicy(run),"Stellar testnet transactions verified");
else console.log("Local replay with signed quote. Ledger inclusion not checked.");
