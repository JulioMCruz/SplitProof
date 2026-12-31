import stocks from "./stocks.json" with {type:"json"};
import {STOCK_ISSUER} from "./issuers.ts";
export const cashIssuer="GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const sizes=[10,50,100,1000];
export const scale=10_000_000n;
export const catalog=stocks;
export const pools=["CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO","CACSQWCMKG45TUHCQ3LXHOB7YEEJH4W376ZHQPXH2IZ3TE4NJHFZMCY7"];
export type Reference={bid:string;share:string;at:number;halted:boolean};
export type Qty={now:string;next:string;effective:number};
export type Route={state:"route"|"no-route"|"unavailable";out:string|null;via:string[]};
export type Sale=Route&{usd:number;units:string;at:number};
export type FeedCheck={id:string;ledger:number;state:"returned"|"104"|"none"|"unavailable";time:number|null};
export type PoolCheck={id:string;ledger:number;oracle:string;reserves:string[]};
export type Screen={symbol:string;id:string;ref:Reference|null;count:Qty|null;registry:string;level:string;contracts:number|null;amms:number|null;balance:string|null;feeds:FeedCheck[]};
export type Coverage={kind:"listing-v1";network:"public";advisoryOnly:true;started:number;completed:number;pools:PoolCheck[];controls:FeedCheck[];rows:Screen[]};
export type Study={pair?:Sale;kind:"exit-v1";network:"public";advisoryOnly:true;symbol:string;id:string;started:number;completed:number;ref:Reference|null;count:Qty|null;reason:string|null;sales:Sale[]};
export const clock=()=>Math.floor(Date.now()/1000);
export function units(text:string){
 if(typeof text!=="string"||!/^\d{1,12}(\.\d{1,24})?$/.test(text))throw Error("Invalid decimal");
 const [i,f=""]=text.split(".");
 return BigInt(i+f.padEnd(7,"0").slice(0,7));
}
export function decimal(n:bigint){
 const s=n.toString().padStart(8,"0");return s.slice(0,-7)+"."+s.slice(-7);
}
export function hold(ref:Reference|null,count:Qty|null,t:number){
 if(!ref||!count)return "No matching reference and share count.";
 if(ref.halted)return "Trading paused at the reference source.";
 if(!/^\d+$/.test(count.now)||!/^\d+$/.test(count.next)||BigInt(count.now)<=0n)return "Invalid share count.";
 if(!Number.isSafeInteger(ref.at)||ref.at>t+5||t-ref.at>=300)return "Reference outside the five-minute window.";
 if(count.now!==count.next)return "Share change pending. Review the effective time.";
 const bid=units(ref.bid),calc=units(ref.share)*BigInt(count.now)/10n**18n;
 if(bid<=0n||calc<=0n||(bid>calc?bid-calc:calc-bid)*10000n>bid*25n)return "Token bid and adjusted share bid differ by more than 25 bp or are invalid.";
 return null;
}
export function quantity(usd:number,bid:string){
 if(!sizes.includes(usd)||units(bid)<=0n)throw Error("Invalid size");
 const [w,f=""]=bid.split(".");
 const result=BigInt(usd)*scale*10n**BigInt(f.length)/BigInt(w+f);
 if(result<=0n)throw Error("Below token precision");
 return decimal(result);
}
export function routeQuery(symbol:string,amount:string){
 if(!catalog.some(s=>s.symbol===symbol)||units(amount)<=0n)throw Error("Unknown token");
 return "https://horizon.stellar.org/paths/strict-send?"+new URLSearchParams({
 source_asset_type:symbol.length>4?"credit_alphanum12":"credit_alphanum4",source_asset_code:symbol,source_asset_issuer:STOCK_ISSUER,
 source_amount:amount,destination_assets:"USDC:"+cashIssuer
 });
}
type Hop={asset_type:string;asset_code?:string;asset_issuer?:string};
type Path={source_asset_code:string;source_asset_issuer:string;source_amount:string;destination_asset_code:string;destination_asset_issuer:string;destination_amount:string;path:Hop[]};
export function bestRoute(rows:Path[],symbol:string,amount:string):Route{
 if(!Array.isArray(rows))throw Error("Missing routes");
 if(!rows.length)return {state:"no-route",out:null,via:[]};
 let best:Path|undefined;
 for(const row of rows){
   if(row.source_asset_code!==symbol||row.source_asset_issuer!==STOCK_ISSUER||
     row.destination_asset_code!=="USDC"||row.destination_asset_issuer!==cashIssuer||
     !/^\d+(\.\d{1,7})?$/.test(row.source_amount)||units(row.source_amount)!==units(amount)||
     !/^\d+(\.\d{1,7})?$/.test(row.destination_amount)||units(row.destination_amount)<=0n||
     !Array.isArray(row.path)||row.path.length>5)throw Error("Unmatched path");
   if(!best||units(row.destination_amount)>units(best.destination_amount))best=row;
 }
 return {state:"route",out:best!.destination_amount,via:best!.path.map(h=>{
   if(h.asset_type==="native")return "XLM";
   if(!h.asset_code||!/^[a-zA-Z0-9]{1,12}$/.test(h.asset_code)||!h.asset_issuer||!/^G[A-Z2-7]{55}$/.test(h.asset_issuer))throw Error("Unidentified hop");
   return h.asset_code+":"+h.asset_issuer;
 })};
}
export function recovery(sale:Sale,ltv:number){
 if(!Number.isInteger(ltv)||ltv<1||ltv>100||!sizes.includes(sale.usd))throw Error("Invalid loan policy");
 if(sale.state!=="route"||!sale.out)return null;
 const debt=BigInt(sale.usd*ltv)*scale/100n;
 const out=units(sale.out);
 return {debt:Number(debt)/1e7,shortfall:Number(debt>out?debt-out:0n)/1e7,percent:Number(out*10000n/debt)/100};
}
export function validStudy(r:Study,symbol:string){
 if(r.kind!=="exit-v1"||r.network!=="public"||!r.advisoryOnly||r.symbol!==symbol||
    !catalog.some(s=>s.symbol===symbol&&s.stellar===r.id)||r.started>r.completed||r.completed-r.started>45)return false;
 if(r.reason)return r.sales.length===0;
 return !hold(r.ref,r.count,r.completed)&&r.sales.length===sizes.length&&r.sales.every((s,i)=>
   s.usd===sizes[i]&&s.units===quantity(s.usd,r.ref!.bid)&&s.at>=r.started&&s.at<=r.completed&&
   (s.state==="route"?s.out!==null&&units(s.out)>0n:(s.state==="no-route"||s.state==="unavailable")&&s.out===null));
}
export function validCoverage(r:Coverage){
 if(r.kind!=="listing-v1"||r.network!=="public"||!r.advisoryOnly||r.started>r.completed||
 r.rows.length!==catalog.length||r.pools.length!==pools.length||!r.pools.every((p,i)=>p.id===pools[i]))return false;
 const ids=[...new Set(r.pools.map(p=>p.oracle).filter(Boolean))];
 return r.rows.every((s,i)=>s.id===catalog[i].stellar&&s.symbol===catalog[i].symbol&&s.feeds.length===ids.length&&s.feeds.every((f,k)=>f.id===ids[k]));
}
