import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {Account,Operation,Networks,TransactionBuilder,rpc} from "@stellar/stellar-sdk";
const server=new rpc.Server("https://mainnet.sorobanrpc.com",{timeout:15000})
const releases=JSON.parse(await readFile("../deployments/testnet.json")).wasm
releases.splitproof_oracle=JSON.parse(await readFile("./src/early-run.json")).oracleDigest
releases.quote_consumer=JSON.parse(await readFile("public/consumer.json")).consumerHash
const results=[]
for(const name of ["splitproof_oracle","share_registry","signed_feed","feed_router","quote_consumer"]){
 const wasm=await readFile("../target/wasm32v1-none/release/"+name+".wasm")
 const digest=createHash("sha256").update(wasm).digest("hex")
 if(releases[name]!==digest)throw Error("Unexpected WASM: "+name)
 const op=Operation.uploadContractWasm({wasm})
 const tx=new TransactionBuilder(new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF","0"),{fee:"100",networkPassphrase:Networks.PUBLIC}).addOperation(op).setTimeout(30).build()
 const a=await server.simulateTransaction(tx)
 results.push({name,digest,bytes:wasm.length,ledger:a.latestLedger,resourceFeeXlm:a.result?Number(a.minResourceFee)/1e7:null,err:a.error?.slice(0,80)})
}
if(results.some(r=>r.err||!r.resourceFeeXlm))throw Error("Incomplete fee simulation");
const terms=await fetch("https://pricefeed.perkos.xyz/v1/prices",{redirect:"error",signal:AbortSignal.timeout(12000)});
const networks=JSON.parse(Buffer.from(terms.headers.get("payment-required"),"base64").toString()).accepts.map(a=>a.network);
const book=await fetch("https://horizon.stellar.org/order_book?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN&limit=20");
const xlm=results.reduce((sum,r)=>sum+r.resourceFeeXlm,0);
const asks=(await book.json()).asks;
let remaining=xlm,cost=0;
for(const r of asks){
 const qty=Math.min(remaining,Number(r.amount));cost+=qty*Number(r.price);remaining-=qty;
 if(remaining<=0)break;
}
if(remaining>0||!Number.isFinite(cost))throw Error("Missing XLM depth");
const budget={generatedAt:new Date().toISOString(),network:"public",mode:"simulation",uploads:results,networks,
 uploadXlm:xlm,estimatedUploadUSDC:cost,limitUSDC:50,unpriced:["creation","setup","initial storage and renewal","signed data and 30 days of reports","inclusion fees"],ready:false};
console.log(JSON.stringify(budget,null,2));
if(process.argv.includes("--save"))await writeFile("../docs/mainnet-budget.json",JSON.stringify(budget,null,2)+"\n");
