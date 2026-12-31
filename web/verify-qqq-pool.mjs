import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {replayPool,verifyPool} from "./src/qqq-receipts.ts";
const run=JSON.parse(await readFile(new URL("./public/qqq-pool.json",import.meta.url)));
const {rows,pool,oracle,recovery}=replayPool(run);
console.log("Blend pool",pool,"SplitProof",oracle);
console.table(rows.map(({label,age,accepted,amount,debt,balance,debtShares})=>({
  label,age,accepted,amount,debt,balance,debtShares
})));
console.log("Refusal to successful draw",recovery,"seconds. Controlled testnet update.");
if(process.argv.includes("--wasm")){
  const wasm=await readFile(new URL("../target/wasm32v1-none/release/qqq_stage.wasm",import.meta.url));
  assert.equal(createHash("sha256").update(wasm).digest("hex"),run.digest);
  console.log("Stage WASM matches",run.digest);
}
if(!process.argv.includes("--offline")){
  console.log(await verifyPool(run),"Stellar testnet transactions verified.");
}
