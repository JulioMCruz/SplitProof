// One testnet-only x402 purchase plus a Soroban price post. No persistent account or real USDC.
import assert from "node:assert/strict";
import {Networks,scValToNative,Address} from "@stellar/stellar-sdk";
import {bringPrices} from "./src/buyer.ts";
import {server} from "./src/stage.ts";
import {LIVE} from "./src/stocks.ts";
import {writeFile} from "node:fs/promises";
assert(!process.env.PRICE_FEED_URL);
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
const ids=[];
const [row]=await bringPrices(line=>{console.log(line);ids.push(line.split("/").at(-1))},true);
const sample={network:"stellar:testnet",symbol:"SPY",price:row.signed.price,time:row.signed.timestamp,receipts:[]};
for(const hash of ids){
 const tx=await server.getTransaction(hash);
 assert.equal(tx.status,"SUCCESS");
 const events=tx.events.contractEventsXdr.flat().filter(e=>e.contractId).map(e=>({
   contract:Address.contract(e.contractId.value).toString(),
   name:e.body.v0.topics.map(t=>scValToNative(t)).join("/"),data:scValToNative(e.body.v0.data)
 }));
 if(!sample.receipts.length)assert(events.some(e=>e.contract==="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"&&e.name.startsWith("transfer/")&&BigInt(e.data.amount??e.data)===10000n));
 else assert(events.some(e=>e.contract===LIVE.feed&&e.name==="posted/SPY"&&BigInt(e.data.price)===BigInt(sample.price)));
 sample.receipts.push({hash,ledger:tx.ledger,feeStroops:Number(tx.resultXdr.feeCharged.toString())});
}
assert.equal(sample.receipts.length,2);
console.log(sample);
await writeFile("../target/spy-payment.json",JSON.stringify(sample,null,2)+"\n");
