import {Address,Keypair,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import {setTimeout as sleep} from "node:timers/promises";
import {send,server,type Visitor} from "./stage.ts";
import {fromRobinhoodChain,fromRegistry,REGISTRY,ROBINHOOD_RPC,STAND_IN,STOCKS,type Count,type Stock} from "./stocks.ts";
import {REPORT_OFFSET,type Entry} from "./watch.ts";

const clock=()=>Math.floor(Date.now()/1000);
export const lastSlot=(now:number)=>Math.floor((now-REPORT_OFFSET)/3600)*3600+REPORT_OFFSET;
type Head={number:string;time:number;hash:string};
export type Sample={head:Head;counts:Count[]};
const seconds=(n:number)=>nativeToScVal(BigInt(n),{type:"u64"});
function valid(n:number){return Number.isSafeInteger(n) && n>0}
async function rpc(method:string,params:unknown[]){
  const response=await fetch(ROBINHOOD_RPC,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw Error("Source unavailable");
  const message=await response.json();
  if(message.id!==1 || !message.result || message.error) throw Error("Missing RPC result");
  return message.result;
}
export async function freshSample(stocks:Stock[]):Promise<Sample>{
  if(Number(await rpc("eth_chainId",[]))!==4663) throw Error("Wrong source network");
  const b=await rpc("eth_getBlockByNumber",["latest",false]);
  if(!/^0x[\da-f]{64}$/i.test(b.hash) || !/^0x[\da-f]+$/i.test(b.number)) throw Error("Invalid block");
  const counts=await fromRobinhoodChain(stocks,b.number);
  const confirmed=await rpc("eth_getBlockByNumber",[b.number,false]);
  if(confirmed.hash!==b.hash || confirmed.timestamp!==b.timestamp || confirmed.number!==b.number)
    throw Error("Source block changed");
  return {head:{number:b.number,time:Number(b.timestamp),hash:b.hash},counts};
}
export function candidates(slot:number,now:number,previous:Entry[],first:Sample,second:Sample,latest:Entry[]){
  if(![slot,now].every(valid) || now<slot || now-slot>840 || !previous.length || previous.length>12 ||
    [first.counts,second.counts,latest].some(rows=>rows.length!==previous.length))
    throw Error("Recovery window or batch invalid");
  const a=first.head,b=second.head;
  if(!valid(a.time)||!valid(b.time)||a.time<slot||a.time<now-45||b.time<=a.time||b.time>now||
    BigInt(b.number)<=BigInt(a.number)||b.hash===a.hash) throw Error("Need two fresh, advancing source blocks");
  return latest.flatMap((r,i)=>{
    const old=previous[i];
    if(!valid(old.checkedAt)||!valid(r.checkedAt)||r.checkedAt>=slot||r.checkedAt!==old.checkedAt) return [];
    if(![old,first.counts[i],second.counts[i],r].every(c=>c.now>0n && c.now===r.now && c.next===c.now &&
      Number.isSafeInteger(c.effectiveAt) && c.effectiveAt>=0 && c.effectiveAt===r.effectiveAt &&
      c.effectiveAt<=Math.min(a.time,r.checkedAt))) return [];
    return [i];
  });
}

export async function recover(guard:string,actor:Visitor,registry=REGISTRY,
  stocks:Stock[]=[...STOCKS,STAND_IN],slot=lastSlot(clock())){
  const previous=await fromRegistry(stocks,registry);
  if(previous.length!==stocks.length || previous.some(r=>!valid(r.checkedAt)||r.checkedAt>clock()+5))
    throw Error("Invalid registry snapshot");
  const due=stocks.filter((_,i)=>previous[i].checkedAt<slot);
  if(!due.length) return {state:"current",due:0,recovered:0};
  const old=previous.filter(r=>r.checkedAt<slot);
  const first=await freshSample(due);
  await sleep(1300);
  const second=await freshSample(due);
  // The newest Robinhood block may be newer than the ledger used for preflight.
  // Wait for a real Stellar close instead of backdating the observation.
  for(let i=0; Number((await server.getLatestLedger()).closeTime)<second.head.time; i++){
    if(i===8) throw Error("Stellar ledger behind source");
    await sleep(1100);
  }
  const latest=await fromRegistry(due,registry);
  const selected=candidates(slot,clock(),old,first,second,latest);
  const stillDue=latest.filter(r=>r.checkedAt<slot).length;
  if(!selected.length) return {state:stillDue?"hold":"current",due:stillDue,recovered:0};
  const retries=selected.map(i=>nativeToScVal({
    token:new Address(due[i].stellar),checked:BigInt(old[i].checkedAt),multiplier:second.counts[i].now,
    effective:BigInt(second.counts[i].effectiveAt),origin:"eip155:4663/erc20:"+due[i].origin
  },{type:{token:["symbol",null],checked:["symbol","u64"],multiplier:["symbol","i128"],
    effective:["symbol","u64"],origin:["symbol","string"]}}));
  const {hash,value}=await send<number>(actor,guard,"recover",[new Address(registry).toScVal(),
    new Address(actor.address).toScVal(),seconds(slot),seconds(second.head.time),xdr.ScVal.scvVec(retries)]);
  const after=await fromRegistry(due,registry);
  if(value!==selected.length || after.length!==due.length || selected.some(i=>after[i].checkedAt<slot ||
      after[i].now!==old[i].now || after[i].next!==old[i].next || after[i].effectiveAt!==old[i].effectiveAt))
    throw Error("Recovery unconfirmed");
  return {state:selected.length===stillDue?"recovered":"partial",due:stillDue,recovered:selected.length,
    hash,slot,blocks:[first.head,second.head],confirmedAt:after[selected[0]].checkedAt};
}

export async function retryScheduled(guard:string){
  const secret=process.env.REPORTER_SECRET;
  if(!secret) throw Error("Missing testnet reporter");
  const key=Keypair.fromSecret(secret);
  const actor:Visitor={address:key.publicKey(),sign:tx=>{tx.sign(key);return tx;}};
  const slot=lastSlot(clock());
  const stocks=[...STOCKS,STAND_IN];
  const entries=await fromRegistry(stocks);
  if(entries.length!==stocks.length || entries.some(r=>!valid(r.checkedAt)||r.checkedAt>clock()+5))
    throw Error("Invalid registry batch");
  const due=stocks.filter((_,i)=>entries[i].checkedAt<slot);
  // One reporter account, sequential transactions. Partial failures leave
  // only the missing records for the next pass, never a blind resubmission.
  const batches=[];
  for(let start=0;start<due.length;start+=12){
    batches.push(await recover(guard,actor,REGISTRY,due.slice(start,start+12),slot));
  }
  return batches;
}
