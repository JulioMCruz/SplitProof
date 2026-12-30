import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./operators.css";
import "./history.css";
import "./workspace.css";
import { observed, coveredSeconds, outage, policies, available, describe, history as h, type Point } from "./qqq-history.ts";
import { cadence } from "./cadence.ts";
import early from "./early-run.json" with { type:"json" };
import posts from "./price-run.json" with { type:"json" };
import review from "./qqq-review.json" with { type: "json" };
import { score, type Review } from "./review-sample.ts";

const el = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T;
const set = (id:string, text:string) => { el(id).textContent=text; };
const value = (id:string) => Number(el<HTMLInputElement>(id).value);
const utc = (time:number) => new Date(time*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
const pct = (r:number|null,n=2) => r===null ? "—" : (r*100).toFixed(n)+"%";
const bps = (b:number|null) => pct(b===null ? null : b/10000,3);
const explorer = "https://stellar.expert/explorer/testnet/tx/";
const href = (id:string,url:string) => { el<HTMLAnchorElement>(id).href=url; };
function download(id:string,body:string,type="application/json") {
  const a=el<HTMLAnchorElement>(id);
  if(a.href.startsWith("blob:")) URL.revokeObjectURL(a.href);
  a.href=URL.createObjectURL(new Blob([body],{type}));
}
function table(id:string,headers:string[],rows:(string|number)[][],selected=-1) {
  const tab=document.createElement("table");
  const head=tab.createTHead().insertRow();
  for(const label of headers) {
    const cell=document.createElement("th");
    cell.scope="col";
    cell.textContent=label;
    head.append(cell);
  }
  const body=tab.createTBody();
  rows.forEach((cells,i)=>{
    const row=body.insertRow();
    if(i===selected) row.className="selected";
    cells.forEach((v,k)=>{
      const cell=row.insertCell();
      cell.dataset.label=headers[k];
      cell.textContent=String(v);
    });
  });
  el(id).replaceChildren(tab);
}
const market=observed();
const selection=el<HTMLSelectElement>("policy");
policies.forEach((p,i)=>selection.add(new Option(p.name,String(i))));
selection.value="2";
const seconds=policies.map(p=>coveredSeconds(p));
function csv(id:string,rows:Point[],i:number,limit:number) {
  const lines=rows.map(p=>[utc(p.time),p.estimate.toFixed(7),p.reference.toFixed(7),p.errorBps.toFixed(6),
    p.countErrorBps.toFixed(6),p.time-p.countAt,p.time-p.priceAt,policies[i].count,policies[i].price,limit,
    available(p,policies[i]),Math.abs(p.errorBps)>limit,p.countTx,p.priceTx].join(","));
  lines.unshift("UTC,candidate_USD,benchmark_USD,signed_gap_bps,count_gap_bps,count_age_s,price_age_s,count_limit_s,price_limit_s,threshold_bps,served,above_limit,count_hash,price_hash");
  download(id,lines.join("\n")+"\n","text/csv");
}
function inspectMinute() {
  const i=value("minute"),p=market[i];
  const served=available(p,policies[value("policy")]);
  set("at",utc(p.time)+" · "+(served ? "Available":"Paused"));
  set("gap","Estimate $"+p.estimate.toFixed(4)+" · Reference $"+p.reference.toFixed(4)+
    " · Signed gap "+bps(p.errorBps)+" · Price age "+Math.floor((p.time-p.priceAt)/60)+" min");
  href("price-link",explorer+p.priceTx);
  href("count-link",explorer+p.countTx);
  document.getElementById("cursor")?.setAttribute("x",String(960*i/market.length));
}
function plot(policy:number,limit:number) {
  const paths=["","",""];
  market.forEach((p,i)=>{
    const group=!available(p,policies[policy]) ? 0 : Math.abs(p.errorBps)>limit ? 2 : 1;
    paths[group]+="M"+((i+.5)*960/market.length).toFixed(2)+" 169v-"+(Math.abs(p.errorBps)*1.65).toFixed(2);
  });
  const svg=document.getElementById("trace")!;
  svg.replaceChildren();
  function add(tag:string, attrs:Record<string,string>) {
    const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [key,val] of Object.entries(attrs)) node.setAttribute(key,val);
    svg.append(node);
  }
  paths.forEach((d,i)=>add("path",{d,fill:"none",stroke:["#989898","var(--ink)","var(--paid)"][i],"stroke-width":"1.28"}));
  add("path",{d:"M0 "+(169-limit*1.65)+"H960",stroke:"var(--ink)","stroke-dasharray":"5 4"});
  add("rect",{id:"cursor",y:"0",width:"2",height:"170",fill:"#e05b37"});
}
function update() {
  const i=value("policy"),limit=value("threshold");
  const all=policies.map(p=>describe(market,p,limit)), current=all[i];
  set("coverage",pct(seconds[i]/(h.end-h.start)));
  set("mean",bps(current.meanBps));
  set("false",current.blockedGood+" / "+(current.n-current.above));
  set("takeaway",current.served+" of 780 quotes available. "+current.servedBad+" of "+current.above+
    " above-limit gaps passed through. The 95th percentile gap was "+bps(current.p95Bps)+" and the maximum was "+bps(current.worstBps)+".");
  table("policy-table",["Policy","48h fresh","Served","Mean gap","False pauses","Missed gaps"],all.map((r,j)=>
    [r.name,pct(seconds[j]/(h.end-h.start)),r.served,bps(r.meanBps),r.blockedGood,r.servedBad]),i);
  plot(i,limit);
  inspectMinute();
  csv("csv",market,i,limit);
}
function stress() {
  const rows=outage(value("outage"));
  const all=policies.slice(0,4).map(p=>describe(rows,p,5));
  const j=Math.min(value("policy"),3);
  const i=j===3 && value("policy")===4 ? 2:j;
  const r=all[i];
  set("stress-result",r.name+" · "+r.served+" of "+r.n+" available. "+r.blockedBad+" of "+r.above+
    " above-limit count errors blocked. "+r.blockedGood+" in-band observations paused.");
  table("stress-table",["Count rule","Available","Worst served gap","False pauses","Missed gaps"],
    all.map(x=>[x.name,pct(x.coverage),bps(x.worstBps),x.blockedGood,x.servedBad]),i);
  csv("stress-csv",rows,i,5);
}
function reviewRows() {
  const entries=review.cases;
  const scores=[...["ageRule","lagRule"].map(key=>score(Object.fromEntries(entries.map(c=>
    [c.id,c[key as "ageRule"|"lagRule"] as Review])))),
    review.results.ollama.totals,review.results.typesafe.totals];
  const names=["Price older than 30 min","Five-minute lag rule","Ollama · "+review.results.ollama.model,"TypeSafe · "+review.results.typesafe.model];
  table("ai-table",["Reviewer","Correct","False alarms","Missed gaps"],scores.map((s,i)=>[names[i],s.correct+"/"+s.total,s.fp,s.fn]));
}
for (const e of h.chain.events) {
  const line=document.createElement("p");
  line.textContent=utc(e.effective)+" · "+(Number(e.before)/1e18).toFixed(7)+" → "+(Number(e.after)/1e18).toFixed(7)+
    " shares per token · "+(e.effective-e.announced)+"s notice";
  el("events").append(line);
}
el<HTMLInputElement>("minute").value=String(market.reduce((best,p,i)=>Math.abs(p.errorBps)>Math.abs(market[best].errorBps)?i:best,0));
selection.onchange=()=>{update();stress();};
el("threshold").onchange=update;
el("minute").oninput=inspectMinute;
el("outage").onchange=stress;
href("minute-source",h.minutes.url);
href("hour-source",h.hourly.url);
download("raw",JSON.stringify(h));
download("review-json",JSON.stringify(review,null,2));
update();
stress();
reviewRows();

const report=cadence();
const step=(name:string)=>early.steps.find(s=>s.label===name)!;
const delay=step("blocked").time-step("open").time;
set("blocked-at","+"+delay+"s");
set("lead",(early.countLimit-delay)+"s");
href("early-loan",explorer+step("blocked").hash);
href("early-repay",explorer+step("pay_back").hash);
href("early-hold",explorer+step("overdue").hash);
download("early-json",JSON.stringify(early,null,2));
set("held-minutes","Trade-off on recorded QQQ data: the hourly rule would have paused "+report.scheduledHoldMinutes+
  " of "+report.minutes+" market minutes. All "+report.inBandHeld+" were within 0.50% of the benchmark. The existing QQQ listing still uses the age limit alone.");
set("paired","Simulation over "+report.pairedMinutes+" matched minutes. The mean absolute gap fell by "+
  pct(1-report.faster.meanBps!/report.hourly.meanBps!,1)+" when only the sampling schedule changed.");
table("cadence-table",["Schedule","Mean gap","95th percentile","Peak","Above 0.50%"],
  [report.hourly,report.faster].map(r=>[r.name,bps(r.meanBps),bps(r.p95Bps),bps(r.worstBps),r.above]));
download("cadence-json",JSON.stringify({report,posts},null,2));
set("post-distance","Confirmed "+(posts[1].time-posts[0].time)+" seconds apart. At ledger close, the signed prices were "+
  posts.map(p=>p.time-p.asOf).join(" and ")+" seconds old.");
href("post-one",explorer+posts[0].tx);
href("post-two",explorer+posts[1].tx);

const verifyButton=el<HTMLButtonElement>("verify-early");
verifyButton.onclick=async()=>{
  verifyButton.disabled=true;
  set("receipt-status","Reading testnet history…");
  try {
    const { verifyEarly }=await import("./early-check.ts");
    const n=await verifyEarly(early,i=>set("receipt-status","Checked "+i+" of 11…"));
    set("receipt-status",n+" receipts verified, including loan outcomes and repayment.");
  } catch {
    set("receipt-status","Verification incomplete. Retry or inspect the saved receipts.");
  } finally {
    verifyButton.disabled=false;
  }
};
