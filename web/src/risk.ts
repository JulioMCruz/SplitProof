import { compareRequest, now, observe, quote } from "./pool-quote.ts";
import { STOCKS } from "./stocks.ts";
import market from "./market-snapshot.json" with {type:"json"};
import positions from "./market-positions.json" with {type:"json"};
import stellar from "./stellar-market.json" with {type:"json"};
import { replayPosition } from "./replay-position.ts";
import { signed } from "./sign-report.ts";
import { debt } from "./demand.ts";

// Public read-only reference case. No client-controlled RPC, position or policy inputs.
const inputs = {tokens:"10",ltv:"70",debt:"1000"};
const policy = {network:"testnet",advisoryOnly:true,poolCalled:false,maxPriceAgeSeconds:300};
function snapshot(symbol:string) {
  const item = market.rows.find(r=>r.symbol===symbol);
  const counts = positions.rows.find(r=>r.symbol===symbol);
  const asset = stellar.rows.find(r=>r.symbol===symbol);
  if (!item || !counts || !asset) return null;
  return {
    external:{source:"Morpho",chainId:market.chainId,borrowedUsd:Math.round(debt(item)*100)/100,
      usdAsOf:market.until,positionsAsOf:positions.until,...counts},
    stellarMainnet:{asOf:stellar.date,source:stellar.source,asset},
    adoption:"Unverified. External debt and Stellar balances do not identify SplitProof users."
  };
}
function send(body:object,status:number,ttl=0) {
  return Response.json(body,{status,headers:{
    "Access-Control-Allow-Origin":"*", "Cache-Control":"no-store",
    "Vercel-CDN-Cache-Control":ttl>0?"public, s-maxage="+ttl:"no-store"
  }});
}
export async function risk(request:Request, read=observe, respond=send) {
  const query=new URL(request.url).searchParams;
  const symbol=query.get("asset");
  const empty={...policy,state:"hold",availableCents:null,limitCents:null,collateralCents:null,expiresAt:null};
  const replay=query.get("case")==="morpho" && symbol ? replayPosition(symbol) : null;
  if (!symbol || query.size!==(replay?2:1) || !STOCKS.some(x=>x.symbol===symbol))
    return send({...empty,reason:"Provide a single supported ticker, e.g. ?asset=QQQ."},400);
  const context={schemaVersion:2,mode:replay?"morpho":"reference",replay,symbol,exampleOnly:true,marketSnapshot:snapshot(symbol)};
  try {
    const observation=await read(symbol);
    if(observation.symbol!==symbol) throw Error("Unexpected asset");
    const q=quote(observation,replay?.inputs??inputs,now(),policy.maxPriceAgeSeconds);
    const ttl=q.state==="estimate"?Math.min(10,(q.expiresAt??0)-now()-1):10;
    return respond({...context,...q,...policy,comparison:compareRequest(q,replay?.requested??"2000")},200,ttl);
  } catch {
    return respond({...context,...empty,reason:"Incomplete reading. Retry before estimating."},503);
  }
}
export async function GET(request:Request) { return risk(request,observe,signed); }
