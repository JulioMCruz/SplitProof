import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {replayExit,verifyExit} from "./src/exit-receipts.ts";
const run=JSON.parse(await readFile(new URL("./public/exit-loan.json",import.meta.url)));
const {rows,pool,oracle,cap}=await replayExit(run);
console.log("Pool",pool,"Oracle",oracle,"Signed exit",run.report.sales[1].out,"Limit",cap);
console.table(rows.map(({label,amount,result,debt,age})=>({label,amount,result,debt,age})));
if(process.argv.includes("--wasm")){
 const code=await readFile("../target/wasm32v1-none/release/exit_stage.wasm");
 assert.equal(createHash("sha256").update(code).digest("hex"),run.digest);
 console.log("Exit stage WASM matches.");
}
if(!process.argv.includes("--offline"))console.log(await verifyExit(run),"Stellar testnet transactions verified");
else console.log("Local replay with signed quote. Ledger inclusion not checked.");
