// Read-only. Download code through public RPC and decode function names without executing WASM.
import {Address,contract,rpc,xdr,scValToNative} from "@stellar/stellar-sdk";
import {examples,replayPool} from "./src/pool-reader.ts";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const bytes=s=>Buffer.from(s).toString("hex");
const key=id=>xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract:new Address(id).toScAddress(),durability:xdr.ContractDataDurability.persistent,key:xdr.ScVal.scvLedgerKeyContractInstance()
}));
const get=async (host)=>{
 const server=new rpc.Server(host);
 const snapshot=await server.getLedgerEntries(...examples.map(e=>key(e.id)));
 const code={};
 async function spec(hash){
   if(!code[hash]){
     const wasm=await server.getContractWasmByHash(hash,"hex");
     assert.equal(createHash("sha256").update(wasm).digest("hex"),hash);
     const s=await contract.Spec.fromWasm(wasm);
     code[hash]=s.funcs().map(f=>new TextDecoder().decode(f.name.bytes)).sort();
   }
 }
 const pools=[];
 for(const {id} of examples){
   const old=replayPool(JSON.parse(await readFile("public/pools/screen-"+id+".json")));
   const entry=snapshot.entries.find(e=>e.key.toXDR("base64")===key(id).toXDR("base64"));
   const v=entry.val.contractData.val.instance;
   const info=Object.fromEntries(v.storage.map(item=>[scValToNative(item.key),scValToNative(item.val)]));
   assert.equal(info.Admin,old.admin);
   assert.equal(info.Name,old.name);
   const hash=bytes(v.executable.wasmHash.value);
   await spec(hash);
   let adminHash=null,adminLedger=null,adminXdr=null;
   if(info.Admin.startsWith("C")){
     const data=await server.getLedgerEntries(key(info.Admin));
     const current=data.entries[0]?.val;
     if(current){
       adminHash=bytes(current.contractData.val.instance.executable.wasmHash.value);
       adminLedger=data.latestLedger;
       adminXdr=current.toXDR("base64");
       await spec(adminHash);
     }
   }
   pools.push({pool:id,hash,admin:info.Admin,adminHash,adminLedger,adminXdr,raw:entry.val.toXDR("base64")});
   console.log(info.Name,info.Config.status,info.Admin.slice(0,8),hash.slice(0,8),adminHash&&code[adminHash].join(" "));
 }
 return {network:"public",ledger:snapshot.latestLedger,source:host,pools,code};
};
let data;
for(const host of ["https://mainnet.sorobanrpc.com","https://soroban-rpc.mainnet.stellar.gateway.fm"]){
 try{data=await get(host);break}catch(error){console.error(error.message,error.stack?.split("\n")[1])}
}
assert(data);
await mkdir("../target",{recursive:true});
await writeFile("../target/permissions-"+data.ledger+".json",JSON.stringify(data,null,2)+"\n");
console.log("Read ledger",data.ledger);
