import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {jointWasm,replayJoint,verifyJoint} from "./src/joint-receipts.ts";
import {decimal} from "./src/exit-model.ts";
const run=JSON.parse(await readFile(new URL("./public/pool-joint.json",import.meta.url)));
for(const f of ["./public/wasm/pool-policy-joint.wasm",...(process.argv.includes("--wasm")?["../target/joint/pool_policy.wasm"]:[])]){
 assert.equal(createHash("sha256").update(await readFile(new URL(f,import.meta.url))).digest("hex"),jointWasm);
}
const {pool,borrower,rows,comparison,residual}=await replayJoint(run);
console.log("Testnet pool",pool,"Administrator",borrower);
console.log("Individual",comparison.singleLimit,"Combined",comparison.sharedLimit,"Separate",comparison.splitDecisions.join(" + "));
console.table(rows.map(({label,requested,amount,before,after,age,result})=>({label,age,requested:decimal(requested),paid:result==="Lent"?decimal(amount):"0",before:decimal(before),after:decimal(after),result})));
console.log("Residual debt",decimal(residual),"tUSD");
if(process.argv.includes("--offline"))console.log("Replayed signatures, debt shares and transfers. No ledger inclusion check.");
else console.log(await verifyJoint(run),"joint testnet transactions verified.");
