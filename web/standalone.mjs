// Rehearse an independent oracle + fixed consumer without a pool or a persistent key.
import {readFile,writeFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import assert from "node:assert/strict";
import {Address,Networks,Operation,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import {newVisitor,send,create,transact,server,patiently,read,codeOf} from "./src/stage.ts";
import {STOCKS,fromRegistry,REGISTRY,LIVE} from "./src/stocks.ts";
import {bringPrices} from "./src/buyer.ts";
import early from "./src/early-run.json" with {type:"json"};

assert(!process.env.PRICE_FEED_URL);
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
const target=STOCKS.find(s=>s.symbol==="SPY");
const wasm=await readFile("../target/wasm32v1-none/release/quote_consumer.wasm");
const consumerHash=createHash("sha256").update(wasm).digest("hex");
const addr=a=>new Address(a).toScVal();
const variant=(s,a)=>xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(s),a]);
const stock=addr(target.stellar);
const asset=variant("Other",xdr.ScVal.scvSymbol("SPY"));
const source=variant("Registry",addr(REGISTRY));
const encode=(o,type)=>nativeToScVal(o,{type:Object.fromEntries(Object.keys(o).map(k=>[k,["symbol",typeof type==="string"?type:type[k]]]))});
const price=await read(LIVE.router,"lastprice",[asset]);
const [{now:multiplier}]=await fromRegistry([target]);
assert(price?.price>0n&&multiplier>0n);
const expected=encode({multiplier,price:price.price*multiplier/(10n**18n)},"i128");
const rule=encode({close_before:21600n,max_move_bps:2000,max_price_age:86400n,max_mark_age:86400n,max_count_age:21600n,watch_for:259200n},
 {close_before:"u64",max_move_bps:"u32",max_price_age:"u64",max_mark_age:"u64",max_count_age:"u64",watch_for:"u64"});
const actor=await newVisitor();
const output="../target/standalone-"+actor.address+".json";
const record={network:"testnet",account:actor.address,oracleHash:early.oracleDigest,consumerHash,asset:target.stellar,router:LIVE.router,registry:REGISTRY,steps:[]};
async function step(label,fn){
 const {value,hash}=await patiently(fn);
 const r=await patiently(async()=>{const a=await server.getTransaction(hash);assert.equal(a.status,"SUCCESS");return a});
 const item={label,hash,time:r.createdAt,ledger:r.ledger,value:typeof value==="string"||Array.isArray(value)?value:null};
 record.steps.push(item);
 console.log(label,hash,item.value);
 await writeFile(output,JSON.stringify(record,(_,v)=>typeof v==="bigint"?String(v):v,2)+"\n");
 return value;
}
const deploy=(name,hash,args)=>{const salt=randomBytes(32);return step(name,()=>create(actor,hash,args,salt))};
await step("upload",()=>transact(actor,"upload",Operation.uploadContractWasm({wasm}),false));
const oracle=await deploy("oracle",record.oracleHash,[addr(actor.address),addr(LIVE.router)]);
assert.equal(await codeOf(oracle,server),record.oracleHash);
await step("list",()=>send(actor,oracle,"list",[stock,asset,source,rule,expected]));
await step("schedule",()=>send(actor,oracle,"set_schedule",[stock,encode({period:3600n,offset:1380n,grace:300n},"u64")]));
const consumer=await deploy("consumer",consumerHash,[addr(oracle),stock]);
assert.equal(await codeOf(consumer,server),consumerHash);
assert.deepEqual(await read(consumer,"pair",[]),[oracle,target.stellar]);
const check=label=>step(label,()=>send(actor,consumer,"check",[],false));
const first=await check("before");
if(first[0]!=="Observed"){
 const rows=await bringPrices(line=>{console.log(line);if(line.startsWith("Posted "))record.pricePost=line.split("/").at(-1)});
 assert(rows.some(r=>r.symbol==="SPY"));
}
const after=await check("after");
assert.equal(after[0],"Observed");
console.log(output);
