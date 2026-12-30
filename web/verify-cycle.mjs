// Public read-only verifier. Offline mode checks signatures and recalculates
// the decisions. Default mode also checks the source transactions on testnet.
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {Address, Networks, scValToNative, TransactionBuilder} from "@stellar/stellar-sdk";
import {checkCycle,requestOutcome} from "./src/quote-cycle.ts";
import {LIVE,REGISTRY,STOCKS} from "./src/stocks.ts";
import {stressBook} from "./src/qqq-book.ts";
import {priceBudget} from "./src/cadence.ts";
import {server,patiently} from "./src/stage.ts";

const data=JSON.parse(await readFile(new URL("./public/qqq-cycle.json",import.meta.url)));
const {steps,observedGap,publicationGap}=await checkCycle(data);
console.table(steps.map(({q,age,issued})=>({
  issued:new Date(issued*1000).toISOString(),age,state:q.state,capacityCents:q.availableCents,
  local35000:requestOutcome(q,35000).state,signed50000:requestOutcome(q,50000).state
})));
console.log("3 archived QQQ signatures verified. Seconds from hold to next estimate:",observedGap,
  "Expiry to next ledger post:",publicationGap);
for(const size of [35000,50000]){
  const {positions,block,fits,flipped}=stressBook(size);
  console.log("External market stress only",{size,positions,block,fits,flipped});
}
console.log("Modeled price coverage at fixed intervals, not measured uptime");
console.table([priceBudget(300),priceBudget(180)]);
if(!process.argv.includes("--offline")){
  for(const post of data.prices){
    const result=await patiently(async()=>{
      const r=await server.getTransaction(post.tx);
      assert.equal(r.status,"SUCCESS");
      return r;
    });
    assert.equal(result.ledger,post.ledger);
    assert.equal(Number(result.createdAt),post.time);
    const events=result.events.contractEventsXdr.flat().filter(e=>e.contractId &&
      Address.contract(e.contractId.value).toString()===LIVE.feed &&
      e.body.v0.topics.map(t=>scValToNative(t)).join("/")==="posted/QQQ");
    assert.equal(events.length,1);
    const price=scValToNative(events[0].body.v0.data);
    assert.equal(price.price,BigInt(post.price));
    assert.equal(Number(price.timestamp),post.asOf);
    console.log("QQQ price",post.tx);
  }
  const {count}=data;
  const response=await fetch("https://horizon-testnet.stellar.org/transactions/"+count.tx,
    {signal:AbortSignal.timeout(20000)});
  assert(response.ok);
  const receipt=await response.json();
  assert(receipt.successful && receipt.hash===count.tx && receipt.ledger===count.ledger);
  assert.equal(Date.parse(receipt.created_at)/1000,count.time);
  const transaction=TransactionBuilder.fromXDR(receipt.envelope_xdr,Networks.TESTNET);
  assert.equal(Buffer.from(transaction.hash()).toString("hex"),count.tx);
  const asset=STOCKS.find(s=>s.symbol==="QQQ");
  const entries=transaction.operations.flatMap(op=>{
    if(op.func?.type!=="hostFunctionTypeInvokeContract")return [];
    const call=op.func.invokeContract;
    if(Address.fromScAddress(call.contractAddress).toString()!==REGISTRY || String(call.functionName)!=="report")return [];
    return scValToNative(call.args[1]).filter(row=>row.token===asset.stellar);
  });
  assert.equal(entries.length,1);
  const c=entries[0].count;
  assert.equal(c.origin.toLowerCase(),("eip155:4663/erc20:"+asset.origin).toLowerCase());
  assert.equal(c.before,c.after);
  assert.equal(String(c.before),count.count);
  assert.equal(Number(c.effective_at),count.effective);
  console.log("QQQ registry",count.tx);
}
