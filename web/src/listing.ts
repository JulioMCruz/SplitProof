import {Account, Address, xdr, Contract, Networks, TransactionBuilder, rpc, scValToNative} from "@stellar/stellar-sdk";
import {BLEND_POOL} from "./mainnet.ts";
import {READER} from "./stage.ts";
import stocks from "./stocks.json" with {type:"json"};
export async function listing(url="https://mainnet.sorobanrpc.com"){
  const server=new rpc.Server(url,{timeout:12000});
  async function read(id:string, method:string, ...args:xdr.ScVal[]){
   const tx=new TransactionBuilder(new Account(READER,"0"),{fee:"100",networkPassphrase:Networks.PUBLIC})
     .addOperation(new Contract(id).call(method,...args)).setTimeout(30).build();
   const ans=await server.simulateTransaction(tx);
   if(!rpc.Api.isSimulationSuccess(ans)||!ans.result){
     if(rpc.Api.isSimulationError(ans)&&method==='lastprice'&&ans.error.includes('Error(Contract, #104)'))return {ledger:ans.latestLedger,value:null,error:104};
     throw Error('Stellar did not return '+method);
   }

   return {ledger:ans.latestLedger,error:null,value:scValToNative(ans.result.retval)};
  }
  const list=await read(BLEND_POOL,"get_reserve_list");
  const qqq=stocks.find(s=>s.symbol==="QQQ")!.stellar;
  const conf=await read(BLEND_POOL,"get_config");
  const allowed=await read(qqq,"authorized",new Address(BLEND_POOL).toScVal());
  const reserves:string[]=list.value;
  if(!Array.isArray(reserves)||!reserves.length||typeof allowed.value!=="boolean")throw Error("Unexpected pool data");
  const prices=await Promise.all([...new Set([...reserves,qqq])].map(async id=>{
   const symbol=await read(id,"symbol");
   const p=await read(conf.value.oracle,"lastprice",xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"),new Address(id).toScVal()]));
   return {id,symbol:symbol.value==="native"?"XLM":symbol.value,listed:list.value.includes(id),price:p.value?{price:String(p.value.price),timestamp:Number(p.value.timestamp)}:null,error:p.error??null,ledger:p.ledger};
  }));
  return {network:"public",pool:BLEND_POOL,ledger:list.ledger,reserves:list.value,oracle:conf.value.oracle,oracleLedger:conf.ledger,qqq,allowed,prices};
}
