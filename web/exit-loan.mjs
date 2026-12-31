// Disposable paired positions. The stage itself checks the Stellar testnet network ID.
import {tick} from "./src/credit-tick.ts";
import {authentic} from "./src/verify-report.ts";
import {readFile,writeFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {Address,Operation,Networks,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with {type:"json"};
import {newVisitor,send,create,transact,server,patiently,UNIT} from "./src/stage.ts";

const wasm=await readFile("../target/wasm32v1-none/release/exit_stage.wasm");
const digest = createHash('sha256').update(wasm).digest('hex');
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const actor = await newVisitor();
const address = a => new Address(a).toScVal();
const who = address(actor.address);

const run={network:"testnet",account:actor.address,digest,steps:[],};
const file="../target/exit-"+actor.address+".json";
console.log(file);
async function step(label, submit) {
  const started = Date.now();
  const {hash, value} = await patiently(submit);
  const confirmed = Date.now();
  const tx = await patiently(async () => {
    const t = await server.getTransaction(hash);
    assert.equal(t.status, 'SUCCESS');
    return t;
  });
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({
    returnValue: tx.returnValue, events: tx.events.contractEventsXdr.flat()
  }).toXDR('base64');
  const entry = {label, hash, ledger: tx.ledger, time: Number(tx.createdAt), started, confirmed, preimage};
  run.steps.push(entry);
  console.log(label, entry.time, entry.ledger, hash, value?.result??value?.pool??String(value));
  await writeFile(file, JSON.stringify(run, null, 2) + '\n');
  return value;
}

await step('upload', () => transact(actor, 'upload', Operation.uploadContractWasm({wasm}), false));

const h=deployment.wasm;
const code=key=>Buffer.from(h[key],"hex");
const parts=xdr.ScVal.scvMap(Object.entries({
  backstop:address(deployment.backstop),dollar:code("share_token"),feed:code("demo_feed"),
  oracle:code("splitproof_oracle"),owner:who,pool:code("blend_pool_v2"),
  registry:code("share_registry")
}).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:nativeToScVal(v)})));
const stage=await step("stage",()=>create(actor,digest,[parts],randomBytes(32)));
const answer=await fetch("https://splitproof.cc/api/markets?credit=SPY",{redirect:"error",signal:AbortSignal.timeout(20000)});
assert(answer.ok);
const {report,proof}=await answer.json();
assert(await authentic(report));
const {fields:[at,time,share,bid,count,qty,out],hash}=await tick(report);
console.log(report.sales[1]);
assert(out*9n>=40n*BigInt(UNIT)&&out*9n<50n*BigInt(UNIT),"This demonstration expects the exit cap between $4 and $5. Keep actual observations.");
run.report=report;run.proof=proof;
const i128=v=>nativeToScVal(v,{type:"i128"});
const raw={at,bid,count,digest:hash,out,qty,share,time};
const arg=xdr.ScVal.scvMap(Object.entries(raw).map(([k,v])=>new xdr.ScMapEntry({
  key:xdr.ScVal.scvSymbol(k),val:k==="digest"?nativeToScVal(v):i128(v)
})));
// A ledger close may trail the HTTP clock. Never weaken the on-chain timestamp check.
await sleep(Math.max(0,Number(at)*1000+6000-Date.now()));
await step("open",()=>send(actor,stage,"open",[who,arg,nativeToScVal(Buffer.from(proof,"base64"))]));
await step("initial",()=>send(actor,stage,"initial",[who]));
const amount=n=>i128(BigInt(n)*BigInt(UNIT));
async function draw(label,n,expected){
 const r=await step(label,()=>send(actor,stage,"draw",[who,nativeToScVal(label==="control"),amount(n)]));
 console.log(String(r.before),String(r.after),String(r.balance));
 assert.equal(r.result,expected);
}
await draw("control",35,"Lent");
await draw("protected",35,"ExitLimit");
await draw("smaller",4,"Lent");
await draw("aggregate",1,"ExitLimit");
await sleep(Math.max(0,Number(at)*1000+67000-Date.now()));
await draw("expired",1,"Expired");
await step("repay",()=>send(actor,stage,"repay",[who,nativeToScVal(false),amount(4)]));
await step("returnControl",()=>send(actor,stage,"repay",[who,nativeToScVal(true),amount(35)]));
console.log("Complete",file);
