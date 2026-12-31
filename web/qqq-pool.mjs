// Disposable testnet fixture. No production keys, customer positions or live loans.
import {readFile,writeFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {Address,Asset,Operation,Networks,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with {type:"json"};
import {newVisitor,send,create,transact,server,patiently,read,UNIT} from "./src/stage.ts";
import {LIVE,REGISTRY,STOCKS} from "./src/stocks.ts";
import {bringPrices} from "./src/buyer.ts";

assert(!process.env.PRICE_FEED_URL,"Use the default testnet buyer.");
const wasm=await readFile("../target/wasm32v1-none/release/qqq_stage.wasm");
const digest = createHash('sha256').update(wasm).digest('hex');
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const actor = await newVisitor();
const address = a => new Address(a).toScVal();
const who = address(actor.address);

const run={network:"testnet",account:actor.address,digest,steps:[],posts:[]};
const file="../target/qqq-"+actor.address+".json";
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
  console.log(label, entry.time, entry.ledger, hash, value?.scene ?
    [value.status,value.accepted,value.debt,value.balance,Number(value.now-value.posted)] : value);
  await writeFile(file, JSON.stringify(run, null, 2) + '\n');
  return value;
}

await step('upload', () => transact(actor, 'upload', Operation.uploadContractWasm({wasm}), false));

const asset=new Asset("QQQ",actor.address);
const stock=asset.contractId(Networks.TESTNET);
await step("stock",()=>transact(actor,"stock",Operation.createStellarAssetContract({asset}),false));
const ref=STOCKS.find(s=>s.symbol==="QQQ").stellar;
const h=deployment.wasm;
const code=key=>Buffer.from(h[key],"hex");
const parts=xdr.ScVal.scvMap(Object.entries({
  backstop:address(deployment.backstop),dollar:code("share_token"),feed:code("demo_feed"),
  oracle:code("splitproof_oracle"),owner:who,pool:code("blend_pool_v2"),
  reference:address(ref),registry:code("share_registry"),router:code("feed_router"),
  signed:address(LIVE.feed),source:address(REGISTRY),stock:address(stock)
}).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:nativeToScVal(v)})));
const stage=await step("stage",()=>create(actor,digest,[parts],randomBytes(32)));
await step("admin",()=>send(actor,stock,"set_admin",[address(stage)]));
const call=(label,method=label,amount)=>step(label,()=>send(actor,stage,method,
  amount?[who,nativeToScVal(BigInt(amount)*BigInt(UNIT),{type:"i128"})]:[who]));
const qqq=xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"),xdr.ScVal.scvSymbol("QQQ")]);
async function post(){
  let hash;
  const rows=await bringPrices(line=>{
    console.log(line);
    if(line.startsWith("Posted ")) hash=line.split("/").at(-1);
  });
  const row=rows.find(r=>r.symbol==="QQQ");
  assert(row&&hash&&/^[a-f0-9]{64}$/.test(hash));
  const value=await patiently(()=>read(LIVE.feed,"lastprice",[qqq]));
  assert.equal(value.timestamp,BigInt(row.signed.timestamp));
  assert.equal(value.price,BigInt(row.signed.price));
  run.posts.push({hash,price:String(value.price),timestamp:Number(value.timestamp)});
}
await post();
await call("open");
await call("initial","snapshot");
assert.equal((await call("oversize","draw",50000)).accepted,false);
assert.equal((await call("accepted","draw",35000)).accepted,true);
const reset=await call("restore_debt","repay",35000);
const expiry=Number(reset.posted)+300;
console.log("Waiting for natural expiry",new Date(expiry*1000).toISOString());
await sleep(Math.max(0,(expiry+8)*1000-Date.now()));
const blocked=await call("blocked","draw",35000);
assert(!blocked.accepted && blocked.status===7 && blocked.debt_shares===reset.debt_shares);
const paid=await call("repaid","repay",100);
assert(paid.status===7 && paid.debt_shares<blocked.debt_shares);
await post();
const recovered=await call("recovered","draw",35000);
assert(recovered.accepted && recovered.status===0 && recovered.debt_shares>paid.debt_shares);
console.log("Complete",file);
