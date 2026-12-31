import {renderCycle} from "./cycle-view.ts";
import "./pool-run-view.ts";
import {firstDay,verifyDay,sessionSummary,closeTime} from "./session.ts";
import {replayPosition,symbols} from "./replay-position.ts";
import {authentic} from "./verify-report.ts";
import {canonical} from "./report-codec.ts";
import type {PoolQuote} from "./pool-widget.ts";
import type {metrics} from "./pilot-metrics.ts";
import "./curator.css";
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const amount=(cents:string)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(cents)/100);
const widget=()=>document.querySelector<PoolQuote>("splitproof-quote")!;
const verify=el<HTMLButtonElement>("verify-position");
const save=el<HTMLAnchorElement>("save-position");
const load=el<HTMLButtonElement>("load-position");
let version=0,blob="",expiryTimer=0;
void renderCycle();
for(const symbol of symbols){
  const b=document.createElement("button");
  b.type="button"; b.textContent=symbol; b.className="line";
  b.onclick=()=>widget().selectAsset(symbol);
  el("case-tabs").append(b);
}
function metric(label:string,value:string,sub:string){
  const wrap=document.createElement("div"),strong=document.createElement("strong"),note=document.createElement("small");
  strong.textContent=value;note.textContent=sub;
  wrap.append(label,strong,note);
  return wrap;
}
function clearFile(){
  if(blob)URL.revokeObjectURL(blob);
  blob="";save.removeAttribute("href");save.hidden=true;
}
export function showCase(symbol:string){
  const id=++version, replay=replayPosition(symbol);
  clearTimeout(expiryTimer);
  clearFile();verify.disabled=false;
  el("qqq-cycle").hidden=symbol!=="QQQ";
  el("qqq-pool").hidden=symbol!=="QQQ";
  const stress=el<HTMLDetailsElement>("case-stress");
  stress.hidden=!replay; stress.open=symbol!=="QQQ";
  const source=el<HTMLAnchorElement>("case-source");
  const numbers=el("case-numbers");
  for(const b of el("case-tabs").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.textContent===symbol));
  source.hidden=numbers.hidden=load.hidden=!replay;
  el("case-caption").textContent="No sampled position for "+symbol+". Select a ticker above for a historical replay.";
  if(replay){
    const {source:s,historical:h,inputs:i,stress}=replay;
    source.href=s.marketUrl;source.textContent="Morpho · block "+s.block+" ↗";
    numbers.replaceChildren(
      metric("Real collateral",i.tokens+" "+symbol,"Largest debt position in selected market"),
      metric("Recorded debt",amount(String(Math.ceil(Number(s.debtUnits)/10000))),"USDG assumed at $1"),
      metric("Modeled capacity",amount(h.availableCents),h.within?"$50,000 fits at 70% LTV":"$50,000 exceeds capacity"),
      metric("Stale price after 8:1",amount(stress.staleAvailableCents),stress.policy==="hold"?"Simulated · SplitProof would withhold":"Simulated · check policy"));
    el("case-caption").textContent=s.at.slice(0,10)+" · Real balances at one block. The $50,000 increase and 8:1 split are hypothetical. The model holds the share price fixed while the share count jumps. No funds move.";
    load.onclick=()=>{
      widget().loadExample(symbol,{...i,requested:replay.requested});
      widget().scrollIntoView({block:"start"});
    };
  }
  const status=el("signature-status");
  status.textContent="Live testnet · 300s maximum price age. Check the current decision separately.";
  const checkLive=async()=>{
    clearTimeout(expiryTimer);
    clearFile();verify.disabled=true;status.textContent="Reading sources and checking the Ed25519 signature…";
    try{
      const response=await fetch("/api/risk?asset="+symbol+(replay?"&case=morpho":""),{cache:"no-store",signal:AbortSignal.timeout(28000)});
      const result=await response.json();
      if(!(await authentic(result))||result.symbol!==symbol||canonical(result.replay)!==canonical(replay)||
        result.network!=="testnet"||result.poolCalled!==false||result.advisoryOnly!==true||result.maxPriceAgeSeconds!==300)throw Error();
      if(id!==version)return;
      blob=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:"application/json"}));
      save.href=blob;save.download="SplitProof-"+symbol+"-"+result.issuedAt+".json";save.hidden=false;
      const approved=response.ok&&result.state==="estimate"&&result.expiresAt*1000>Date.now();
      const text=approved?"Testnet capacity at read "+amount(result.availableCents)+" · expires "+new Date(result.expiresAt*1000).toISOString().slice(11,19)+" UTC":
        "No current estimate · "+(result.state==="hold"?result.reason:"Reading expired.");
      const at=new Date(result.issuedAt*1000).toISOString().slice(11,19);
      const age=result.priceAt?" · price age "+(result.issuedAt-result.priceAt)+"s / 300s":"";
      const prefix="Ed25519 verified · "+at+" UTC"+age+" · ";
      status.textContent=prefix+text;
      if(approved)expiryTimer=window.setTimeout(()=>{
        if(id===version)status.textContent=prefix+"Estimate expired. Check the live report again.";
      },Math.max(0,result.expiresAt*1000-Date.now()));
    }catch{if(id===version)status.textContent="Could not verify this report. Treat it as unavailable."}
    finally{if(id===version)verify.disabled=false}
  };
  verify.onclick=checkLive;
  if(symbol==="QQQ"&&location.hostname==="splitproof.cc")void checkLive();
}
function renderMetrics(id:string, rows:ReturnType<typeof metrics>[]){
    const display=(n:number|null,suffix:string)=>n===null?"—":n+suffix;
    el(id).replaceChildren(...rows.map((m:ReturnType<typeof metrics>)=>metric(m.symbol+" · availability",display(m.availabilityPct,"%"),
      m.estimated+" estimates / "+m.planned+" minutes · "+m.missing+" missed · "+m.errors+" errors · "+m.holds+" holds · "+m.paired+" paired · mean error "+display(m.meanAbsoluteBps," bps")+" · in-band holds "+display(m.inBandHoldPct,"%")+" · p95 recovery "+display(m.p95Seconds,"s"))));
}
let refreshing=false;
let archived=false;
async function refreshDay(){
  if(refreshing || archived)return;
  refreshing=true;
  const status=el("session-status");
  try{
    const response=await fetch("/api/pilot?day="+firstDay,{cache:"no-store",signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error();
    const report=await response.json();
    const d=await verifyDay(report);
    el("qqq-session").textContent=sessionSummary(d,report.issuedAt,Math.floor(Date.now()/1000));
    archived=d.archived;
    const label=d.archived?"Signed close":"Signed snapshot";
    status.textContent=d.status+" · "+d.reads+" / 390 minutes recorded · "+d.planned+" due · "+label+
      " verified · "+new Date(report.issuedAt*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
    renderMetrics("session-grid",d.planned?d.results:[]);
  }catch{
    status.textContent="Dec 31 log unavailable, outdated or invalid.";
    el("qqq-session").textContent="No verified session metrics available. Open the pilot to retry.";
    el("session-grid").replaceChildren();
  }finally{refreshing=false}
}
async function refreshPilot(){
  try{
    const response=await fetch("/api/pilot",{cache:"no-store",signal:AbortSignal.timeout(20000)});
    const r=await response.json();
    if(!response.ok||!await authentic(r)||r.kind!=="pilot")throw Error();
    el("pilot-state").textContent=r.status+" · "+r.progress.reduce((n:number,d:{minutes:number})=>n+d.minutes*3,0).toLocaleString("en-US")+" / 5,850 samples";
    renderMetrics("pilot-grid",r.metrics);
    el("pilot-probe").textContent=r.preflight?"Preflight excluded · "+r.preflight.rows.filter((x:{reference:string|null;state:string})=>x.reference&&x.state!=="error").length+"/3 oracle comparisons available · "+new Date(r.preflight.time*1000).toISOString():"Preflight pending. No rehearsal counts toward the results.";
    el("pilot-days").replaceChildren(...r.progress.map((d:{day:string;minutes:number})=>{
      const a=document.createElement("a");a.href="/api/pilot?day="+d.day;a.textContent=d.day+" ("+d.minutes+"/390) ↗";a.target="_blank";a.rel="noreferrer";return a;
    }));
  }catch{el("pilot-state").textContent="No verified results available";el("pilot-grid").replaceChildren();el("pilot-probe").textContent=""}
}
void refreshPilot();
void refreshDay();
function refreshVisible(){
  if(document.hidden || archived)return;
  const now=Date.now()/1000;
  if(now>=closeTime-390*60 && now<closeTime+3600)void refreshDay();
}
window.setInterval(refreshVisible,60000);
document.addEventListener("visibilitychange",refreshVisible);
const pilot=el<HTMLDetailsElement>("pilot-panel");
pilot.addEventListener("toggle",()=>{if(pilot.open){void refreshPilot();void refreshDay()}});
function openPilot(){
  if(location.hash==="#pilot-panel"){pilot.open=true;pilot.scrollIntoView({block:"start"})}
}
window.addEventListener("hashchange",openPilot);
openPilot();
