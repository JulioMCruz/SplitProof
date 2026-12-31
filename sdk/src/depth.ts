import {authentic} from "./verify-report.ts";
import {catalog,clock,decimal,hold,quantity,scale,units,type Qty,type Reference} from "./exit-model.ts";

export type Candidate={via:string[];out:string};
export type Book={host:string;ledger:number;date:number;at:number;amount:string;symbol:string;routes:Candidate[]};
export type AssetDepth={symbol:string;id:string;ref:Reference|null;count:Qty|null;at:number;sdf:Book|null;lobstr:Book|null};
export type DepthReport={kind:"depth-v1";network:"public";advisoryOnly:true;started:number;completed:number;issuedAt:number;rows:AssetDepth[]};
type Verdict="PASS"|"REJECT"|"HOLD";
const first=(r:Candidate)=>r.via[0]??"USDC";
const key=(r:Candidate)=>JSON.stringify(r.via);
const max=(a:bigint,b:bigint)=>a>b?a:b;
function result(decision:Verdict,reason:string,quote:Candidate|null=null,limit:string|null=null){
  return {decision,reason,quote,limit};
}
function checkBook(book:Book,row:AssetDepth,amount:string,host:string){
  return book.host===host&&book.symbol===row.symbol&&book.amount===amount&&
    [book.ledger,book.at,book.date].every(n=>Number.isSafeInteger(n)&&n>0)&&
    Math.abs(book.date-book.at)<=10&&book.at<=row.at&&row.at-book.at<=8&&
    Array.isArray(book.routes)&&new Set(book.routes.map(key)).size===book.routes.length&&
    book.routes.every(r=>/^\d{1,12}\.\d{1,7}$/.test(r.out)&&units(r.out)>0n&&Array.isArray(r.via)&&
      r.via.length<=5&&r.via.every(a=>/^(XLM|[a-zA-Z0-9]{1,12}:G[A-Z2-7]{55})$/.test(a)));
}
// Match an entire ordered path (including issuers), never add quotes from two providers.
function match(a:Candidate[],b:Candidate[],debt:bigint){
  if(!a.length&&!b.length)return result("REJECT","No route returned by either provider");
  const common:Candidate[]=[];
  for(const r of a) {
    const twin=b.find(v=>key(v)===key(r));
    if(!twin)continue;
    const x=units(r.out),y=units(twin.out),hi=max(x,y),lo=x+y-hi;
    if((hi-lo)*100n<=hi) common.push({via:r.via,out:decimal(lo)});
  }
  if(!common.length)return result("HOLD","No matching path within 1%");
  const best=common.reduce((p,r)=>units(p.out)>=units(r.out)?p:r);
  const exit=units(best.out)*95n/100n*9n/10n;
  const cap=exit<35n*scale?exit:35n*scale;
  return debt<=cap?result("PASS","Covers this request",best,decimal(cap)):
    result("REJECT",debt>35n*scale?"Above 70% LTV":"Insufficient exit depth",best,decimal(cap));
}
export function scenario(row:AssetDepth,debt:bigint,at:number){
  const blocked=(reason:string)=>({base:result("HOLD",reason),stress:result("HOLD",reason),removed:null});
  const {ref,count,sdf:a,lobstr:b}=row;
  const why=hold(ref,count,at);
  if(why||!ref)return blocked(why??"Missing reference");
  if(!a||!b)return blocked("Missing provider response");
  const amount=quantity(50,ref.bid);
  if(!checkBook(a,row,amount,"horizon.stellar.org")||!checkBook(b,row,amount,"horizon.stellar.lobstr.co")||
     Math.abs(a.ledger-b.ledger)>2||Math.abs(a.at-b.at)>5||Math.min(a.at,b.at)<=at-60)
    return blocked("Stale or inconsistent provider evidence");
  const base=match(a.routes,b.routes,debt);
  if(!base.quote)return {base,stress:base,removed:null};
  // Drop every path sharing the best confirmed first market on BOTH servers.
  const removed=first(base.quote);
  const survives=(r:Candidate)=>first(r)!==removed;
  return {base,stress:match(a.routes.filter(survives),b.routes.filter(survives),debt),removed};
}

export async function replayDepth(input:unknown,requestedUSD:string){
  if(typeof requestedUSD!=="string"||!/^\d{1,7}(\.\d{1,7})?$/.test(requestedUSD)||units(requestedUSD)<=0n)throw Error("Invalid loan");
  const debt=units(requestedUSD);
  const report=structuredClone(input) as DepthReport;
  if(!report||!await authentic(report)||report.kind!=="depth-v1"||report.network!=="public"||
    report.advisoryOnly!==true||![report.started,report.completed,report.issuedAt].every(Number.isSafeInteger)||
    report.completed<report.started||report.completed-report.started>=60||report.issuedAt<report.completed||
    report.issuedAt>report.completed+5||report.issuedAt>clock()+5||
    !Array.isArray(report.rows)||report.rows.length!==catalog.length)throw Error("Invalid depth report");
  const rows=report.rows.map((row,i)=>{
    if(row.symbol!==catalog[i].symbol||row.id!==catalog[i].stellar||!Number.isSafeInteger(row.at)||
      row.at<report.started||row.at>report.completed||[row.sdf,row.lobstr].some(b=>b&&b.at<report.started))
      throw Error("Invalid asset or timing");
    return {...row,...scenario(row,debt,report.completed)};
  });
  return {mode:"replay" as const,advisoryOnly:true,requestedUSD,report,rows};
}
export async function depth(requestedUSD:string){
  const res=await fetch("https://splitproof.cc/api/markets?depth=47",{signal:AbortSignal.timeout(60000),redirect:"error",cache:"no-store"});
  if(!res.ok)throw Error("Screen unavailable");
  const answer=await replayDepth(await res.json(),requestedUSD);
  const now=clock();
  if(now>=answer.report.started+60||answer.report.completed>now+5)throw Error("Refresh expired depth report");
  return {...answer,mode:"live" as const,expiresAt:answer.report.started+60,
    rows:answer.report.rows.map(row=>({...row,...scenario(row,units(requestedUSD),now)}))};
}
