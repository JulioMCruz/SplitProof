import {Asset,Networks} from "@stellar/stellar-sdk";
import {reference} from "./scan.ts";
import {fromRobinhoodChain} from "./stocks.ts";
import {STOCK_ISSUER} from "./issuers.ts";
import {catalog,clock,quantity,routeQuery,bestRoute} from "./exit-model.ts";

async function paths(symbol:string,amount:string,host:string) {
  try {
    const url=routeQuery(symbol,amount).replace("horizon.stellar.org",host);
    const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(6500),cache:"no-store"});
    if(!res.ok) throw Error("Path query failed");
    const ledger=Number(res.headers.get("latest-ledger"));
    const date=Date.parse(res.headers.get("date")??"")/1000;
    const rows=(await res.json())._embedded.records;
    if(!Number.isSafeInteger(ledger)||ledger<=0||!Number.isSafeInteger(date)||!Array.isArray(rows)) throw Error("Missing ledger or date");
    const routes=rows.map((row:Parameters<typeof bestRoute>[0][number])=>{
      const {via,out}=bestRoute([row],symbol,amount);
      if(!out) throw Error("Missing proceeds");
      return {via,out};
    });
    return {host,ledger,date,at:clock(),amount,symbol,routes};
  } catch {return null}
}

// Endpoints, assets, and sale size are fixed here. No user-supplied quote is signed.
export async function depthScreen() {
  const started=clock();
  const counts=await fromRobinhoodChain().catch(()=>[]);
  async function sample(i:number) {
    const s=catalog[i],symbol=s.symbol;
    if(new Asset(symbol,STOCK_ISSUER).contractId(Networks.PUBLIC)!==s.stellar) throw Error("Contract mismatch");
    const ref=await reference(s).catch(()=>null);
    const count=counts[i]?{now:String(counts[i].now),next:String(counts[i].next),effective:counts[i].effectiveAt}:null;
    const amount=ref?quantity(50,ref.bid):null;
    const [sdf,lobstr]=amount?await Promise.all(["horizon.stellar.org","horizon.stellar.lobstr.co"].map(h=>paths(symbol,amount,h))):[null,null];
    return {symbol,id:s.stellar,ref,count,at:clock(),sdf,lobstr};
  }
  const rows:Awaited<ReturnType<typeof sample>>[]=[];
  let next=0;
  async function worker(){
    while(next<catalog.length){
      const i=next++;
      rows[i]=await sample(i);
      await new Promise(r=>setTimeout(r,350));
      if(clock()-started>=50) throw Error("Screen timed out");
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return {kind:"depth-v1" as const,network:"public" as const,advisoryOnly:true as const,started,completed:clock(),rows};
}
