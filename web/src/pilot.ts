import {legacy as name,loadDay,record,type Storage} from "./pilot-store.ts";
import {get,put,list} from "@vercel/blob";
import {createHash,timingSafeEqual} from "node:crypto";
import {symbols,replayPosition} from "./replay-position.ts";
import {opening,sessions,metrics,slot,type Sample,type Point,type Log} from "./pilot-metrics.ts";
import {now,observe,quote} from "./pool-quote.ts";
import {ROBINHOOD_RPC} from "./stocks.ts";
import {archiveWindow,firstDay,closeTime,summarizeDay} from "./session.ts";
import {seal,signed} from "./sign-report.ts";

const store:Storage={
  async read(path){
    const file=await get(path,{access:"private",useCache:false});
    if(!file)return null;
    if(file.statusCode!==200)throw Error("Store unavailable");
    return await new Response(file.stream).json() as Log;
  },
  async keys(prefix){
    const page=await list({prefix,limit:1000});
    if(page.hasMore)throw Error("Pilot key limit exceeded");
    return page.blobs.map(b=>b.pathname);
  },
  async create(path,body){
    await put(path,body,{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:"application/json"});
  }
};
async function readDay(day:string){return {log:await loadDay(store,day)}}
async function rpc(method:string,params:unknown[]){
  const response=await fetch(ROBINHOOD_RPC,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(9500)});
  if(!response.ok)throw Error();
  const value=(await response.json()).result;
  if(!value)throw Error();
  return value;
}
async function references(time:number){
  const head=await rpc("eth_getBlockByNumber",["latest",false]);
  const blockTime=Number(head.timestamp);
  if(!Number.isSafeInteger(blockTime)||blockTime>time+10||time-blockTime>60)throw Error();
  const prices=await Promise.all(symbols.map(async symbol=>{
    try{
      const to=replayPosition(symbol)!.source.oracle;
      const price=BigInt(await rpc("eth_call",[{to,data:"0xa035b1fe"},head.number]));
      return price>0n?String(price):null;
    }catch{return null}
  }));
  return {block:String(BigInt(head.number)),blockTime,prices};
}
async function readAsset(symbol:string,time:number):Promise<Sample>{
  try{
    const observed=await observe(symbol);
    if(Math.floor(observed.observed/60)!==Math.floor(time/60))throw Error();
    const q=quote(observed,replayPosition(symbol)!.inputs,now(),300);
    return {symbol,state:q.state,reason:q.reason,price:q.priceUnits,priceAt:q.priceAt,observed:q.observed,
      source:q.reading.source,registry:q.reading.registry,checkedAt:q.reading.checkedAt,reference:null,availableCents:q.availableCents};
  }catch{return {symbol,state:"error",reason:"Read unavailable",observed:time,price:null,priceAt:null,
    source:null,registry:null,checkedAt:null,reference:null,availableCents:null}}
}
export async function sample(time:number,minute:number):Promise<Point>{
  const [ref,rows]=await Promise.all([references(time).catch(()=>null),Promise.all(symbols.map(s=>readAsset(s,time)))]);
  rows.forEach((r,i)=>{r.reference=ref?.prices[i]??null});
  return {time,minute,block:ref?.block??null,blockTime:ref?.blockTime??null,rows};
}
const archiveName = name(firstDay + "-close");
async function archive() {
  const file = await get(archiveName,{access:"private",useCache:false});
  if (file && file.statusCode !== 200) throw Error("Archive unavailable");
  return file;
}
async function freezeDay() {
  if (await archive()) return;
  const {log} = await readDay(firstDay);
  const rows = Object.values(log);
  summarizeDay(rows,now(),true);
  const report = seal({kind:"pilot-log",date:firstDay,archived:true,rows});
  await put(archiveName, JSON.stringify(report), {access:"private",contentType:"application/json",
    addRandomSuffix:false,allowOverwrite:false});
}
export async function tick(request:Request){
  const secret=process.env.CRON_SECRET;
  const hash=(value:string)=>createHash("sha256").update(value).digest();
  if(!secret||!timingSafeEqual(hash(request.headers.get("authorization")??""),hash("Bearer "+secret)))return new Response(null,{status:401});
  if(archiveWindow(now())){
    try{await freezeDay();return new Response(null,{status:204})}
    catch{return new Response("Archive failed",{status:503})}
  }
  const current=slot(now());
  if(!current)return new Response(null,{status:204});
  const {day,minute}=current;
  let phase="sample";
  try{
    const start=now();
    if(slot(start)?.minute!==minute){phase="slot-crossed";throw Error()}
    const point=await sample(start,minute);
    phase="checkpoint";
    if(!await record(store,day,point,(stage,attempt,kind)=>console.warn("pilot-storage",day,minute,stage,attempt,kind)))return new Response(null,{status:204});
    return Response.json({day,minute,recorded:point.rows.length});
  }catch(e){
    console.error("pilot-tick",day,minute,phase,e instanceof Error?e.constructor.name:"unknown");
    return new Response("Sampling failed",{status:503})}
}
export async function summary(request:Request){
  const query=new URL(request.url).searchParams;
  const date=query.get("day");
  const t=now();
  if(query.size&&(query.size!==1||!date||![...sessions,"preflight"].includes(date)))return new Response(null,{status:400});
  try{
    if(date){
      if(date===firstDay && t>=closeTime+120){
        const file=await archive();
        if(file)return new Response(file.stream,{headers:{"Content-Type":"application/json","Cache-Control":"public, max-age=300","Access-Control-Allow-Origin":"*"}});
      }
      const {log}=await readDay(date);
      return signed({kind:"pilot-log",date,rows:Object.values(log)},200,30);
    }
    const logs:Record<string,Log>={};
    await Promise.all(["preflight",...sessions.filter(d=>opening(d)<=t)].map(async d=>{logs[d]=(await readDay(d)).log}));
    const progress=sessions.map(day=>({day,minutes:Object.keys(logs[day]??{}).length,
      elapsed:Math.min(390,Math.max(0,Math.floor((t-opening(day))/60)))}));
    const status=t<opening(sessions[0])?"scheduled":progress.every(d=>d.elapsed===390)?
      (progress.every(d=>d.minutes===390)?"complete":"ended with gaps"):"in progress";
    return signed({kind:"pilot",status,progress,preflight:logs.preflight[0]??null,
      metrics:symbols.map(s=>metrics(logs,t,s)),plannedAssetMinutes:5850,
      basis:"Testnet vs Morpho mainnet oracle at observed block. USDG at par. In-band holds are a proxy, not confirmed false positives."},200,25);
  }catch{return Response.json({status:"storage unavailable"},{status:503})}
}
