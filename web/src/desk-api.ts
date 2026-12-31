import {depthScreen} from "./depth-scan.ts";
import {createPrivateKey,sign} from "node:crypto";
import {tick} from "./credit-tick.ts";
import {get,put} from "@vercel/blob";
import {createHash,timingSafeEqual} from "node:crypto";
import {scan,study} from "./scan.ts";
import {catalog,clock,validStudy,validCoverage} from "./exit-model.ts";
import {seal,signed} from "./sign-report.ts";
import {authentic} from "./verify-report.ts";

const today=()=>new Date().toISOString().slice(0,10);
const path=(day:string)=>"splitproof/screen-v1/"+day+".json";
const historical=(day:string)=>/^20\d\d-\d\d-\d\d$/.test(day)&&day>="2026-12-31"&&day<=today();
async function stored(day:string){
 const f=await get(path(day),{access:"private",useCache:false});
 if(!f)return null;
 if(f.statusCode!==200)throw Error("Storage unavailable");
 const doc=await new Response(f.stream).json();
 if(!await authentic(doc)||doc.kind!=="daily-screen-v1"||doc.day!==day)throw Error("Archive mismatch");
 return doc;
}
function problem(message:string,status:number){
 return Response.json({message},{status,headers:{"Cache-Control":"no-store"}});
}
export async function markets(request:Request){
 const params=new URL(request.url).searchParams;
 const symbol=params.get("asset"),day=params.get("day");
 try{
   if(params.size===1&&params.get("depth")==="47"){
     return signed(await depthScreen(),200,30);
   }
   if(!params.size){
     const body=await scan();
     if(!validCoverage(body))throw Error();
     return signed(body,200,180);
   }
   if(params.size===1&&day&&historical(day)){
     const doc=await stored(day);
     return doc?Response.json(doc,{headers:{"Cache-Control":"public,max-age=120"}}):problem("No archive for this day.",404);
   }
   // Only server-fetched data. No caller-supplied price, route or message is signed.
   if(params.size===1&&params.get("credit")==="SPY"){
     const report=seal(await study(catalog.find(s=>s.symbol==="SPY")!));
     const {bytes}=await tick(report);
     if(clock()-report.started>=45)throw Error("Late quote");
     const key=createPrivateKey({format:"der",type:"pkcs8",key:Buffer.from(process.env.SPLITPROOF_REPORT_KEY!,"base64")});
     const proof=sign(null,bytes,key).toString("base64");
     return Response.json({report,proof},{headers:{"Cache-Control":"no-store"}});
   }
   const stock=catalog.find(s=>s.symbol===symbol);
   if(params.size!==1||!stock)return problem("Use one supported ticker or archive date.",400);
   const body=await study(stock);
   if(!validStudy(body,stock.symbol))throw Error();
   return signed(body,200,15);
 }catch{return problem("Unable to verify source data.",503)}
}
export async function record(request:Request){
 const secret=process.env.CRON_SECRET;
 const hash=(s:string)=>createHash("sha256").update(s).digest();
 if(!secret||!timingSafeEqual(hash(request.headers.get("authorization")??""),hash("Bearer "+secret)))return new Response(null,{status:401});
 try{
   const day=today();
   if(await stored(day))return new Response(null,{status:204});
   const coverage=await scan();
   if(!validCoverage(coverage)||!coverage.pools.every(p=>p.ledger>0)||!coverage.rows.some(r=>r.ref&&r.count))throw Error();
   const exits=await Promise.all(["SPY","QQQ","NVDA"].map(symbol=>study(catalog.find(s=>s.symbol===symbol)!)));
   if(day!==today()||!exits.every(s=>validStudy(s,s.symbol)))throw Error();
   const data=seal({kind:"daily-screen-v1",day,coverage,exits,finished:clock()});
   await put(path(day),JSON.stringify(data),{access:"private",contentType:"application/json",allowOverwrite:false,addRandomSuffix:false});
   return Response.json({day,assets:coverage.rows.length});
 }catch{return problem("Incomplete archive.",503)}
}
