import {authentic} from "./verify-report.ts";
import {canonical} from "./report-codec.ts";
import {replayPosition} from "./replay-position.ts";
import {LIVE,REGISTRY} from "./stocks.ts";
export const firstSlot=Date.parse("2026-12-31T01:14:10Z")/1000;

export async function checkSeries(samples:(Record<string,unknown>|null)[]){
  if(samples.length!==13)throw Error("Incomplete window");
  const position=replayPosition("QQQ");
  const states:string[]=[];
  for(const [index,s] of samples.entries()){
    if(s===null){states.push("missing");continue}
    if(!(await authentic(s))||s.network!=="testnet"||s.symbol!=="QQQ"||s.mode!=="morpho"||
      canonical(s.replay)!==canonical(position)||s.advisoryOnly!==true||s.poolCalled!==false||
      s.maxPriceAgeSeconds!==300||s.oracle!==LIVE.oracle||s.registry!==REGISTRY||
      typeof s.issuedAt!=="number"||Math.abs(s.issuedAt-firstSlot-index*60)>=30||
      typeof s.observed!=="number"||s.observed>s.issuedAt||s.issuedAt-s.observed>=60)
      throw Error("Invalid signed sample "+index);
    if(s.state==="estimate"){
      if(typeof s.priceAt!=="number"||s.issuedAt>=s.priceAt+300||typeof s.availableCents!=="string"||
        typeof s.expiresAt!=="number"||s.issuedAt>=s.expiresAt)throw Error("Expired estimate");
    }else if(s.state!=="hold"||s.availableCents!==null)throw Error("Invalid hold");
    states.push(s.state);
  }
  const total=(label:string)=>states.filter(s=>s===label).length;
  return {states,estimated:total("estimate"),held:total("hold"),missing:total("missing")};
}
