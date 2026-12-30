import {authentic} from "./verify-report.ts";
import {canonical} from "./report-codec.ts";
import {replayPosition} from "./replay-position.ts";
import {compareRequest,quote} from "./pool-quote.ts";
import {LIVE,REGISTRY,STOCKS} from "./stocks.ts";

type Receipt = {tx:string; ledger:number; time:number};
type Post = Receipt & {price:number; asOf:number};
type Count = Receipt & {count:string; effective:number};
export type Cycle = {reports:Record<string,unknown>[]; prices:Post[]; count:Count};

function check(ok:unknown): asserts ok {
  if (!ok) throw Error("QQQ evidence mismatch");
}

// Re-run the production policy at the original decision times. No historical
// capacity is ever passed to the live widget as a current observation.
export async function checkCycle(data:Cycle) {
  const {reports,prices,count}=data;
  const position=replayPosition("QQQ")!;
  const asset=STOCKS.find(s=>s.symbol==="QQQ")!;
  check(reports.length===3 && prices.length===2);
  for(const r of [...prices,count]){
    check(/^[0-9a-f]{64}$/.test(r.tx) && Number.isSafeInteger(r.ledger) && r.ledger>0 && Number.isSafeInteger(r.time));
  }
  check(new Set([prices[0].tx,prices[1].tx,count.tx]).size===3);
  check(count.count===position.source.sharesPerToken && Number.isSafeInteger(count.effective) && count.effective<=count.time);
  const fixed={now:BigInt(count.count),next:BigInt(count.count),effectiveAt:count.effective};
  const steps=[];
  for(const [i,r] of reports.entries()){
    check(await authentic(r));
    check(r.network==="testnet" && r.symbol==="QQQ" && r.mode==="morpho" && r.maxPriceAgeSeconds===300 &&
      r.advisoryOnly===true && r.poolCalled===false && r.oracle===LIVE.oracle && r.registry===REGISTRY &&
      r.stellar===asset.stellar && r.sourceContract===asset.origin && r.decimals===7 && r.exampleOnly===true &&
      canonical(r.inputs)===canonical(position.inputs) && canonical(r.replay)===canonical(position));
    const issued=r.issuedAt,observed=r.observed;
    const post=prices[i===2?1:0];
    check(typeof issued==="number" && Number.isSafeInteger(issued) &&
      typeof observed==="number" && Number.isSafeInteger(observed) && issued>=observed && issued-observed<60 &&
      post.ledger>count.ledger && post.time<=observed && count.time<=observed && Number.isSafeInteger(post.asOf) && post.asOf<=post.time &&
      Number.isSafeInteger(post.price) && post.price>0);
    const price=BigInt(post.price)*fixed.now/10n**18n;
    const q=quote({symbol:"QQQ",observed,origin:fixed,copy:{...fixed,checkedAt:count.time},
      price,priceAt:post.asOf},position.inputs,issued,300);
    for(const key of ["reading","state","reason","priceAt","priceUnits","expiresAt","collateralCents","limitCents","availableCents"] as const)
      check(canonical(q[key])===canonical(r[key]));
    check(canonical(compareRequest(q,position.requested))===canonical(r.comparison));
    const age=issued-post.asOf;
    check(q.reading.level==="match" && (i===1 ? age>=300 && q.state==="hold" : age<300 && q.state==="estimate"));
    steps.push({issued,age,post,q});
  }
  const [first,hold,last]=steps;
  check(first.issued<hold.issued && hold.issued<last.issued && last.post.time>hold.issued &&
    last.post.asOf>first.post.asOf && last.post.ledger>first.post.ledger);
  return {steps,expiry:first.post.asOf+300,observedGap:last.issued-hold.issued,
    publicationGap:last.post.time-(first.post.asOf+300)};
}

export function requestOutcome(q:ReturnType<typeof quote>,dollars:number) {
  if(!Number.isSafeInteger(dollars)||dollars<1||dollars>999999999) throw Error("Invalid request");
  return compareRequest(q,String(dollars));
}
