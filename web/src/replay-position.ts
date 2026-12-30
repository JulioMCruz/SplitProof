import { inspect } from "./watch.ts";
import cases from "./morpho-cases.json" with {type:"json"};
export const symbols = cases.map(c=>c.symbol);
const requestedCents=5_000_000n;
export function replayPosition(symbol:string) {
  const source=cases.find(c=>c.symbol===symbol);
  if(!source)return null;
  const raw=BigInt(source.collateralUnits);
  const owed=BigInt(source.debtUnits);
  const debtCents=(owed+9999n)/10000n;
  // Morpho oracle returns loan base units per collateral base unit, scaled by 10^36.
  const collateralCents=raw*BigInt(source.oraclePrice)/(10n**36n*10000n);
  const available=(value:bigint)=>{
    const limit=value*70n/100n;
    return limit>debtCents?limit-debtCents:0n;
  };
  const current=available(collateralCents),stale=available(collateralCents*8n);
  const count=BigInt(source.sharesPerToken),t=Date.parse(source.at)/1000;
  const mismatch=inspect(symbol,{now:count*8n,next:count*8n,effectiveAt:0},
    {now:count,next:count,effectiveAt:0,checkedAt:t},t);
  const format=(v:bigint,d:number)=>{const s=v.toString().padStart(d+1,"0");return s.slice(0,-d)+"."+s.slice(-d)};
  return {source,inputs:{tokens:format(raw/100000000000n,7),debt:format(debtCents,2),ltv:"70"},
    requested:format(requestedCents,2),requestedCents:String(requestedCents),
    historical:{collateralCents:String(collateralCents),availableCents:String(current),within:current>=requestedCents},
    stress:{simulated:true,ratio:8,staleAvailableCents:String(stale),staleWithin:stale>=requestedCents,
      excessCapacityCents:String(stale-current),policy:mismatch.level==="match"?"estimate":"hold",reason:mismatch.reason},
    assumptions:"Stored borrow balance at indexed block. USDG assumed at par. Tokens rounded down to 7 decimals, debt up to cents. Hypothetical 70% LTV and $50,000 increase. No actual loan or split implied."};
}
