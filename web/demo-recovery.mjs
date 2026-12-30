// Independent testnet registry, throwaway reporter and an accelerated slot.
import {randomBytes,createHash} from "node:crypto";
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {setTimeout as sleep} from "node:timers/promises";
import {Address,Networks,Operation,xdr,nativeToScVal} from "@stellar/stellar-sdk";
import {newVisitor,transact,server,create,patiently} from "./src/stage.ts";
import {STOCKS,STAND_IN,fromRegistry} from "./src/stocks.ts";
import {freshSample,recover} from "./src/recover.ts";
import {publishCounts} from "./src/reporter.ts";
import deployment from "../deployments/testnet.json" with {type:"json"};

assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
const wasm=await readFile("../target/wasm32v1-none/release/report_guard.wasm");
const actor=await newVisitor();
const run={network:"testnet",actor:actor.address,code:createHash("sha256").update(wasm).digest("hex"),steps:[]};
const file="../target/recovery-"+actor.address+".json";
console.log(file);
async function record(label,tx){
  const t=await patiently(async()=>{const t=await server.getTransaction(tx.hash); assert.equal(t.status,"SUCCESS"); return t});
  const stroops=Number(t.resultXdr.feeCharged);
  assert(Number.isSafeInteger(stroops)&&stroops>0);
  const row={label,hash:tx.hash,time:Number(t.createdAt),ledger:t.ledger,stroops};
  run.steps.push(row);
  console.log(label,row.time,row.hash);
  await writeFile(file,JSON.stringify(run,null,2)+"\n");
  return row.time;
}
const upload=await transact(actor,"upload",Operation.uploadContractWasm({wasm}),false);
assert.equal(Buffer.from(upload.value).toString("hex"),run.code);
await record("upload",upload);
const guard=await create(actor,run.code,[],randomBytes(32));
run.guard=guard.value;
await record("guard",guard);
const registry=await create(actor,deployment.wasm.share_registry,[xdr.ScVal.scvVec([new Address(actor.address).toScVal()]),
  nativeToScVal(1,{type:"u32"})],randomBytes(32));
run.registry=registry.value;
assert.notEqual(run.registry,deployment.registry);
await record("registry",registry);
const symbols=["QQQ","SNDK","SPY","NVDA","AAPL","MSFT","TSLA","AMZN","GOOGL","META","AMD"];
const all=process.argv.includes("--all");
const stocks=[...STOCKS.filter(s=>all||symbols.includes(s.symbol)),STAND_IN];
run.tokens=stocks.map(s=>s.stellar);
run.batches=[];
let checked=0;
for(let offset=0;offset<stocks.length;offset+=12){
  const batch=stocks.slice(offset,offset+12);
  const initial=await freshSample(batch);
  const first=await publishCounts(actor,run.registry,batch,initial.counts);
  checked=await record("initial",first);
  run.batches.push({initialBlock:initial.head,tokens:batch.map(t=>t.stellar),checked});
}
run.slot=checked+5;
await sleep(Math.max(0,(run.slot+3)*1000-Date.now()));
const rows=await fromRegistry(stocks,run.registry);
assert(rows.every(r=>r.checkedAt<run.slot));
run.attempt=Math.floor(Date.now()/1000);
for(const group of run.batches){
  const batch=stocks.filter(stock=>group.tokens.includes(stock.stellar));
  group.attempt=Math.floor(Date.now()/1000);
  group.retry=await recover(run.guard,actor,run.registry,batch,run.slot);
  assert.equal(group.retry.recovered,batch.length);
  const closed=await record("recovered",group.retry);
  assert.equal(closed,group.retry.confirmedAt);
}
const again=await recover(run.guard,actor,run.registry,stocks,run.slot);
assert.equal(again.state,"current");
run.repeat=again;
await writeFile(file,JSON.stringify(run,null,2)+"\n",{flag:"w"});
console.log("Recovered",stocks.length,"in",run.steps.at(-1).time-run.attempt,"seconds. Repeat:",again.state);
