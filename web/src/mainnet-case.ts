import { ROBINHOOD_RPC,STOCKS } from "./stocks.ts";
import { STOCK_ISSUER } from "./issuers.ts";
import {mainnet} from "./mainnet.ts";

const pool="0x93ac768bc4980028bdf3c332a0a569ff173e5321";
const usdg="0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const swap="0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";
const updated="0x2205df4534432b2f60654a3fdb48737ffdaf3e9edb1a498bd985bc026b15b055";
const calls=[
  ["SNDK","0xe9d3cc34db8675163ca980b9d54455fead391e6c51ccb6b05d827b12d0127528","0xe28b7053f432ae5400c6168140cbe15638399715519a0a39b16b505fb9fc9d9a"],
  ["SNDK","0x7c1b0cee7947ebd40e1f6d3d08b166c5420b022b0091dd34b4ca288c9d8d0f8f",updated],
  ["SNDK","0x6133adb5ea1f0abfe6a55089e5d95fa353a0f2cf87a5db2d0cec05188c033d2e","0xa274116fec684497d55e11cc9516edaa8d206c8b5f84c4603e32572c37f8e6dd"],
  ["QQQ","0x5232150fd0aaa0ccf3d41394bd9f5f47d782c99f0bbc1462cd8e03a280b6ef21",updated]
];
function check(ok:unknown):asserts ok{if(!ok)throw Error("Unexpected public chain data");}
async function json(url:string,options:RequestInit={}){
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw Error("Public node unavailable");
  return r.json();
}
async function rpc(method:string,params:unknown[]){
  const r=await json(ROBINHOOD_RPC,{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  check(r.result&&!r.error);return r.result;
}
const hex=(n:number)=>"0x"+n.toString(16);
const origin=(symbol:string)=>STOCKS.find(s=>s.symbol===symbol)!.origin.toLowerCase();
type Log={address:string;topics:string[];data:string;transactionHash:string;blockHash:string;blockNumber:string;logIndex:string;removed:boolean};
function words(data:string,length:number){
  check(data.length===2+64*length && /^0x[0-9a-f]+$/i.test(data));
  return data.slice(2).match(/.{64}/g)!.map(w=>BigInt("0x"+w));
}
async function stamp(l:Log){
  const b=await rpc("eth_getBlockByNumber",[l.blockNumber,false]);
  check(!l.removed && b.hash===l.blockHash && b.number===l.blockNumber && b.transactions.includes(l.transactionHash));
  return {hash:l.transactionHash,block:Number(b.number),blockHash:b.hash as string,time:Number(b.timestamp),index:Number(l.logIndex)};
}
async function issuer([symbol,tx,topic]:string[]){
  const r=await rpc("eth_getTransactionReceipt",[tx]);
  check(r.status==="0x1" && r.transactionHash===tx);
  const hits:Log[]=r.logs.filter((l:Log)=>l.address.toLowerCase()===origin(symbol)&&l.topics[0]===topic);
  check(hits.length===1 && hits[0].transactionHash===tx && hits[0].blockHash===r.blockHash);
  const receipt={...await stamp(hits[0]),symbol,contract:origin(symbol),topic};
  const [before,after,at]=topic===updated?words(hits[0].data,3):[0n,0n,0n];
  return {...receipt,before:String(before),after:String(after),effective:Number(at)};
}
async function sampleSwaps(effective:number){
  const call=(to:string,data:string)=>rpc("eth_call",[{to,data},"latest"]);
  check((await call(pool,"0x0dfe1681")).endsWith(usdg.slice(2)) &&
    (await call(pool,"0xd21220a7")).endsWith(origin("SNDK").slice(2)));
  check(Number(await call(usdg,"0x313ce567"))===6 && Number(await call(origin("SNDK"),"0x313ce567"))===18);
  const low=119120050, high=119120630;
  const firstBlock=await rpc("eth_getBlockByNumber",[hex(low),false]);
  const logs:Log[]=await rpc("eth_getLogs",[{address:pool,topics:[swap],fromBlock:hex(low),toBlock:hex(high)}]);
  check(Number(firstBlock.timestamp)<effective && logs.length>0 && logs.length<1000);
  logs.sort((a,b)=>Number(a.blockNumber)-Number(b.blockNumber)||Number(a.logIndex)-Number(b.logIndex));
  const swaps=[];
  for(const l of logs){
    check(l.address.toLowerCase()===pool && l.topics[0]===swap);
    const [a,b]=words(l.data,5).map(x=>BigInt.asIntN(256,x));
    check(a*b<0n);
    const row=await stamp(l);
    if(row.time<effective) continue;
    swaps.push({...row,usdgUnits:String(a),tokenUnits:String(b),
      priceMicros:Number(-a*10n**18n/b)});
  }
  check(swaps.length);
  return {pool,usdg,low,high,swaps};
}
async function stellarTrade(){
  const op="281167534362599425";
  const root="https://horizon.stellar.org/";
  const r=await json(root+"operations/"+op);
  const trades=await json(root+"trades?base_asset_type=credit_alphanum4&base_asset_code=SNDK&base_asset_issuer="+STOCK_ISSUER+
    "&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN&cursor="+op+"-1&order=asc&limit=1");
  const t=trades._embedded.records[0];
  check(r.id===op && r.transaction_successful && t?.id===op+"-2" && t.ledger_close_time===r.created_at &&
    t.base_asset_issuer===STOCK_ISSUER && t.base_asset_code==="SNDK" && t.counter_asset_code==="USDC");
  const tx=await json(root+"transactions/"+r.transaction_hash);
  check(tx.successful&&tx.hash===r.transaction_hash&&tx.created_at===r.created_at);
  return {op,trade:t.id as string,tx:tx.hash as string,ledger:Number(tx.ledger),time:Date.parse(r.created_at)/1000,
    sndk:t.base_amount as string,usdc:t.counter_amount as string};
}
export async function readCase(){
  check(Number(await rpc("eth_chainId",[]))===4663);
  const [pause,split,resume,qqq]=await Promise.all(calls.map(issuer));
  check(pause.time<split.time && split.time<split.effective && split.effective<resume.time &&
    split.before==="1000000000000000000" && split.after==="8000000000000000000");
  const market=await sampleSwaps(split.effective);
  return {pause,split,resume,qqq,market,stellar:await stellarTrade()};
}
export async function verifyCase(saved:Awaited<ReturnType<typeof readCase>>){
  const [events,live]=await Promise.all([readCase(),mainnet()]);
  check(JSON.stringify(events)===JSON.stringify(saved) && live.sameCode && live.stock);
  return live;
}
