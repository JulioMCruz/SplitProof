import {Account,Address,Asset,Contract,Networks,rpc,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import {READER} from "./stage.ts";
import {STOCK_ISSUER} from "./issuers.ts";
import {fromRegistry,fromRobinhoodChain,type Stock,type Count} from "./stocks.ts";
import {inspect,reportDeadline} from "./watch.ts";
import {bestRoute,catalog,clock,decimal,hold,pools,quantity,routeQuery,sizes,units,type Coverage,type FeedCheck,type PoolCheck,type Reference,type Sale,type Study} from "./exit-model.ts";

async function json(url:string){
 const response=await fetch(url,{signal:AbortSignal.timeout(5500),redirect:"error"});
 if(!response.ok)throw Error("Read failed");
 return response.json();
}
export async function reference(s:Stock):Promise<Reference>{
 const a=await json("https://api.robinhood.com/rhj/prices/"+s.symbol);
 const q=a.quotes.find((r:{tokenSymbol:string})=>r.tokenSymbol===s.symbol);
 if(q?.currency!=="USD"||typeof q.isTradingHalt!=="boolean"||
 !q.deployments.some((d:{chainId:number;contractAddress:string})=>d.chainId===4663&&d.contractAddress.toLowerCase()===s.origin.toLowerCase())
 ||units(q.bid)<=0n||units(q.tokenBid)<=0n||!Number.isFinite(Date.parse(q.generatedAt)))throw Error("Invalid market");
 return {share:q.bid,bid:q.tokenBid,at:Math.floor(Date.parse(q.generatedAt)/1000),halted:q.isTradingHalt};
}
const encode=(c?:Count)=>c?{now:String(c.now),next:String(c.next),effective:c.effectiveAt}:null;
export async function study(s:Stock):Promise<Study>{
 const started=clock();
 if(new Asset(s.symbol,STOCK_ISSUER).contractId(Networks.PUBLIC)!==s.stellar)throw Error("Unmatched contract");
 const [ref,counts]=await Promise.all([reference(s).catch(()=>null),fromRobinhoodChain([s]).catch(()=>[])]);
 const count=encode(counts[0]);
 const sample:Study={kind:"exit-v1",network:"public",advisoryOnly:true,symbol:s.symbol,id:s.stellar,started,completed:clock(),ref,count,reason:hold(ref,count,clock()),sales:[]};
 if(sample.reason||!ref)return sample;
 const readSale=async(usd:number,amount:string):Promise<Sale>=>{
   try{
     const r=await json(routeQuery(s.symbol,amount));
     return {usd,units:amount,...bestRoute(r._embedded.records,s.symbol,amount),at:clock()};
   }catch{return {usd,units:amount,state:"unavailable",out:null,via:[],at:clock()}}
 };
 const twice=decimal(units(quantity(50,ref.bid))*2n);
 const sales=await Promise.all([...sizes.map(usd=>readSale(usd,quantity(usd,ref.bid))),
   ...(twice===quantity(100,ref.bid)?[]:[readSale(100,twice)])]);
 sample.completed=clock();
 sample.reason=hold(ref,count,sample.completed);
 if(!sample.reason){
   sample.sales=sales.slice(0,sizes.length);
   // Independently rounded $100 can represent one extra 10^-7 token.
   // Only a strict-send for exactly twice the $50 lot is comparable.
   if(sales.length>sizes.length)sample.pair=sales[sizes.length];
 }
 return sample;
}
const servers=["https://mainnet.sorobanrpc.com","https://soroban-rpc.mainnet.stellar.gateway.fm"].map(url=>new rpc.Server(url,{timeout:5500}));
async function read(id:string,method:string,...args:xdr.ScVal[]){
 const tx=new TransactionBuilder(new Account(READER,"0"),{fee:"100",networkPassphrase:Networks.PUBLIC})
 .addOperation(new Contract(id).call(method,...args)).setTimeout(30).build();
 for(const server of servers){
   try{
     const a=await server.simulateTransaction(tx);
     if(rpc.Api.isSimulationSuccess(a)&&a.result)return {value:scValToNative(a.result.retval),ledger:a.latestLedger,err:false};
     if(rpc.Api.isSimulationError(a)&&method==="lastprice"&&a.error.includes("Error(Contract, #104)"))return {value:null,ledger:a.latestLedger,err:true};
   }catch{continue}
 }
 throw Error("Unavailable pool");
}
async function pool(id:string):Promise<PoolCheck>{
 try{
   const [r,c]=await Promise.all([read(id,"get_reserve_list"),read(id,"get_config")]);
   if(!Array.isArray(r.value)||!r.value.length||!Address.fromString(c.value.oracle))throw Error();
   return {id,ledger:r.ledger,oracle:c.value.oracle,reserves:r.value};
 }catch{return {id,ledger:0,oracle:"",reserves:[]}}
}
async function check(id:string,token:string):Promise<FeedCheck>{
 try{
   const arg=xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"),new Address(token).toScVal()]);
   const {ledger,value,err}=await read(id,"lastprice",arg);
   return {id,ledger,state:err?"104":value?.price>0n?"returned":"none",time:value?Number(value.timestamp):null};
 }catch{return {id,ledger:0,state:"unavailable",time:null}}
}
async function parallel<T,R>(list:T[],n:number,fn:(s:T)=>Promise<R>){
 const out:R[]=[];let next=0;
 await Promise.all(Array.from({length:n},async()=>{
   while(next<list.length){const i=next++;out[i]=await fn(list[i])}
 }));
 return out;
}
type Balance={asset_code:string;asset_issuer:string;contract_id:string;num_contracts:number;num_liquidity_pools:number;liquidity_pools_amount:string};
export async function scan():Promise<Coverage>{
 const started=clock();
 const [seen,balances,source,registry,refs]=await Promise.all([
   Promise.all(pools.map(pool)),
   json("https://horizon.stellar.org/assets?asset_issuer="+STOCK_ISSUER+"&limit=200")
    .then(a=>a._embedded.records as Balance[]).catch(()=>[]),
   fromRobinhoodChain().catch(()=>[]),fromRegistry().catch(()=>[]),
   parallel(catalog,5,s=>reference(s).catch(()=>null))
 ]);
 const oracles=[...new Set(seen.map(p=>p.oracle).filter(Boolean))];
 const controls=(await Promise.all(oracles.map(async id=>{
   const reserves=[...new Set(seen.filter(p=>p.oracle===id).flatMap(p=>p.reserves))];
   return parallel(reserves,3,async token=>({...await check(id,token),token}));
 }))).flat();
 const checks=await parallel(catalog,5,s=>Promise.all(oracles.map(id=>check(id,s.stellar))));
 const completed=clock();
 const rows=catalog.map((s,i)=>{
   const b=balances.find(x=>x.asset_issuer===STOCK_ISSUER&&x.contract_id===s.stellar&&x.asset_code===s.symbol);
   const reading=inspect(s.symbol,source[i],registry[i],completed);
   const due=reading.checkedAt&&reportDeadline(reading.checkedAt)<=completed;
   return {symbol:s.symbol,id:s.stellar,ref:refs[i],count:encode(source[i]),registry:reading.registry,level:due?"overdue":reading.level,
     contracts:b?.num_contracts??null,amms:b?.num_liquidity_pools??null,balance:b?.liquidity_pools_amount??null,feeds:checks[i]};
 });
 return {kind:"listing-v1",network:"public",advisoryOnly:true,started,completed,pools:seen,controls,rows};
}
