import { observed } from "./qqq-history.ts";
export type Review = "flag" | "quiet";
export const action = (bad:boolean):Review => bad ? "flag":"quiet";

// Two representative observations per cell of the 30-minute price-age
// rule's confusion matrix. A deliberately balanced diagnostic, not prevalence.
export function sampleCases() {
  const rows=observed();
  const groups = new Map<string,number[]>();
  for (let i=5; i<rows.length; i++) {
    const p=rows[i];
    if (p.time-rows[i-5].time!==300) continue;
    const key=String(p.time-p.priceAt>1800)+"/"+String(Math.abs(p.errorBps)>50);
    groups.set(key,[...(groups.get(key)??[]),i]);
  }
  if (groups.size!==4) throw new Error("Expected all four groups");
  const idx=Array.from(groups.values()).flatMap(group=>{
    if(group.length<2) throw new Error("Insufficient cases");
    return [group[Math.floor(group.length/4)],group[Math.floor(3*group.length/4)]];
  }).sort((a,b)=>a-b);
  return idx.map((i,j)=>{
    const p=rows[i], lag=rows[i-5];
    const features={
      priceAgeSeconds:p.time-p.priceAt, countAgeSeconds:p.time-p.countAt,
      gapToFiveMinuteOldCloseBps:Number(((p.estimate/lag.reference-1)*10000).toFixed(3))
    };
    return {id:"q"+(j+1),time:p.time,features,
      expected:action(Math.abs(p.errorBps)>50), ageRule:action(features.priceAgeSeconds>1800),
      lagRule:action(Math.abs(features.gapToFiveMinuteOldCloseBps)>50)};
  });
}
export function score(decisions:Record<string,Review>, cases=sampleCases()) {
  let fp=0,fn=0,tp=0,tn=0;
  for (const {id,expected} of cases) {
    const answer=decisions[id];
    if(answer!=="flag" && answer!=="quiet") throw new Error("Invalid or missing review");
    if(answer==="flag") expected==="flag"?tp++:fp++;
    else expected==="flag"?fn++:tn++;
  }
  return {correct:tp+tn,total:cases.length,fp,fn,tp,tn};
}
