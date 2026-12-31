import type {SplitProof} from "../../sdk/src/index.ts";
import {decimal,scale,units} from "./exit-model.ts";

type Asset = Awaited<ReturnType<typeof SplitProof.replayDepth>>["rows"][number];
type Result = Asset["base"];
const ceil = (n:bigint,d:bigint)=>(n+d-1n)/d;
const shortfall = (need:bigint,available:bigint)=>decimal(need>available ? need-available : 0n);

// Reverse both floors in sdk/src/depth.ts. A larger quote cannot raise
// the fixed $50 lot's 70% LTV ceiling. Quotes are in USDC, debt is in USD.
export function minimumDepth(request:string) {
  if(!/^\d{1,7}(\.\d{1,7})?$/.test(request)||units(request)<=0n) throw Error("Invalid depth request");
  const debt=units(request);
  if(debt>35n*scale)return null;
  return decimal(ceil(ceil(debt*10n,9n)*100n,95n));
}

function capacity(result:Result,debt:bigint,target:string|null) {
  // Two valid empty path lists are an explicit refusal at this lot size.
  // An absent or inconsistent witness supplies no measurable limit or gap.
  const missing=result.decision==="HOLD";
  const noRoute=result.decision==="REJECT"&&!result.quote;
  const cap=missing?null:noRoute?"0.0000000":result.limit;
  return {
    cap,
    uncovered:cap===null?null:shortfall(debt,units(cap)),
    additional:!missing&&target&&result.quote?shortfall(units(target),units(result.quote.out)):null,
    noRoute
  };
}

// Advisory curator overlay. The SDK still reports the two independent
// decisions. The stricter rule requires capacity with the first market gone.
export function listing(row:Pick<Asset,"base"|"stress">,request:string) {
  const minimum=minimumDepth(request),debt=units(request);
  const base=capacity(row.base,debt,minimum),stress=capacity(row.stress,debt,minimum);
  const decision=[row.base.decision,row.stress.decision].includes("HOLD")?"HOLD":
    row.base.decision==="PASS"&&row.stress.decision==="PASS"?"PASS":"REJECT";
  const limit=base.cap===null||stress.cap===null?null:
    units(base.cap)<=units(stress.cap)?base.cap:stress.cap;
  return {base,stress,minimum,decision,limit};
}
