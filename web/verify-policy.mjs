import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {replayPolicy,verifyPolicy} from "./src/policy-receipts.ts";
const run=JSON.parse(await readFile(new URL("./public/pool-policy.json",import.meta.url)));
const {rows,pool,oracle,borrower}=await replayPolicy(run);
console.log("Pool",pool,"Oracle",oracle,"Administrator",borrower);
console.table(rows.map(({label,amount,result,limit,age})=>({label,amount,result,limit,age})));
if(process.argv.includes("--wasm")){
 const code=await readFile("../target/wasm32v1-none/release/pool_policy.wasm");
 assert.equal(createHash("sha256").update(code).digest("hex"),run.digest);
 console.log("Policy stage WASM matches.");
}
if(!process.argv.includes("--offline"))console.log(await verifyPolicy(run),"Stellar testnet transactions verified");
else console.log("Local replay with signed quote. Ledger inclusion not checked.");
