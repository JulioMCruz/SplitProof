// Run from web/ as node observe-exit.mjs. Read-only public Horizon paths for one fixed SPY lot.
import {bestRoute,routeQuery,units} from "./src/exit-model.ts";
import {appendFileSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {createHash} from "node:crypto";
const destination="spy-"+Date.now()+".ndjson";
console.log(destination);
const lot="0.0688503",started=Date.now(),url=routeQuery("SPY",lot);
for(let i=0;i<=160;i++){
 const target=started+15000*i;
 await sleep(Math.max(0,target-Date.now()));
 const start=Date.now();
 const point={i,target,start,lot,url};
 if(start-target>3000)point.state="missed";
 else try {
   const res=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(9500)});
   point.http=res.status;
   point.serverTime=res.headers.get("date");
   point.age=res.headers.get("age");
   if(!res.ok)throw Error();
   const b=await res.text();
   point.hash=createHash("sha256").update(b).digest("hex");
   const route=bestRoute(JSON.parse(b)._embedded.records,"SPY",lot);
   Object.assign(point,route);
   if(route.out){
     const raw=units(route.out);
     point.policy5=String(raw*9500n/10000n*9n/10n);
     point.policy6=String(raw*9400n/10000n*9n/10n);
   }
 }catch{point.state="unavailable"}
 point.elapsedMs=Date.now()-start;
 appendFileSync(destination,JSON.stringify(point)+"\n");
 if(i%20===0)console.log(i,point.state,point.out,point.elapsedMs);
}
