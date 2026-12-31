import {SplitProof,type Candidate} from "../../sdk/src/index.ts";
import {routeQuery,units,decimal} from "./exit-model.ts";
import {listing} from "./depth-listing.ts";
import "./depth.css";

const el=(k:string)=>document.getElementById("depth-"+k)!;
const input=(k:string)=>el(k) as HTMLInputElement;
const text=(k:string,s:string)=>{el(k).textContent=s};
const loan=()=>input("loan").value;
const fmt=(n:number)=>new Date(n*1000).toISOString().replace("T"," ").replace(".000Z"," UTC");
const ticker=(a:string)=>a.split(":")[0];
const path=(sym:string,r:Candidate)=>[sym,...r.via.map(ticker),"USDC"].join(" → ");
type Screen=Awaited<ReturnType<typeof SplitProof.replayDepth>>;
type Row=Screen["rows"][number];
let screen:Screen|undefined,selected="SPY",mode:"base"|"stress"="base",revision=0;
let until=0;
const select=el("loan") as HTMLSelectElement;
function setLoan(amount:string){
  const previous=select.querySelector("option[data-custom]");
  if(previous?.getAttribute("value")!==amount)previous?.remove();
  if(!Array.from(select.options).some(o=>o.value===amount)){
    const option=new Option("$"+amount,amount);
    option.dataset.custom="true";
    select.add(option);
  }
  select.value=amount;
}
const money=(amount:string|null)=>amount===null?"Unknown":amount;
function outcome(id:string,decision:string){
  text(id,decision);el(id).dataset.result=decision;
}
function review(r:Row){
  const request=screen!.requestedUSD;
  const {base,stress,minimum,limit,decision}=listing(r,request);
  const current=r[mode];
  outcome("start",r.base.decision);
  outcome("end",r.stress.decision);
  text("out",r.base.quote?.out??(base.noRoute?"No path":"Unknown"));
  text("fallback",r.stress.quote?.out??(stress.noRoute?"No path":"Unknown"));
  text("cap",money(base.cap));text("backup",money(stress.cap));
  text("gap",money(base.uncovered));text("short",money(stress.uncovered));
  el("detail").dataset.view=mode;
  const action=decision==="HOLD"?"Hold":decision==="PASS"?"Depth supports":"Defer";
  text("guidance",action+" "+r.symbol+" at $"+request);
  el("guidance").dataset.result=decision;
  const removed=r.removed?r.symbol+" → "+ticker(r.removed):"";
  const boundary=limit!==null&&units(limit)>0n;
  text("change",decision==="HOLD"?
    (r.base.decision==="HOLD"?"The loan cap is unknown.":"The backup cap is unknown.")+" "+r.stress.reason.replace(/\.?$/,".") :
    stress.noRoute?(removed?"Without "+removed+", neither provider returns a path.":"Neither provider returns a path for this lot.")+" No loan is supported at this size." :
    "Without "+removed+", the maximum loan is $"+limit+".");
  let condition="";
  if(minimum===null) condition="The request exceeds 70% LTV. Reduce it to $35 or less and recheck both exits.";
  else if(decision==="HOLD")condition="Recheck on a fresh signed report. Both scenarios need valid inputs and a common path returning at least "+minimum+" USDC.";
  else if(decision==="PASS")condition="Both exits clear the "+minimum+" USDC minimum. Refresh before listing to check that the quotes still hold.";
  else condition="Reconsider when each scenario has a confirmed quote of at least "+minimum+" USDC."+
    (stress.additional?" The backup needs "+stress.additional+" more USDC.":"");
  text("condition",condition);
  el("test").hidden=!boundary;
  if(boundary){
    text("size","Test the backup limit");
    const test=(above:boolean)=>{
      input("filter").value="";
      setLoan(decimal(units(limit)+(above?1n:0n)));
      mode="stress";
      void refresh("amount");
    };
    el("at").onclick=()=>test(false);
    el("above").onclick=()=>test(true);
  }
  text("verdict",(mode==="base"?"Confirmed":"After loss")+" · "+current.decision);
  el("verdict").dataset.result=current.decision;
}

function detail(r:Row){
  const current=r[mode],d=el("paths");
  d.replaceChildren();
  text("symbol",r.symbol);
  text("lot",(r.sdf?.amount??r.lobstr?.amount??"—")+" "+r.symbol+" · "+current.reason);
  review(r);
  const add=(name:string,s:string)=>{
    const k=document.createElement("dt"),v=document.createElement("dd");
    k.textContent=name;v.textContent=s;d.append(k,v);
  };
  add("Confirmed path",r.base.quote?path(r.symbol,r.base.quote):"—");
  add("First market removed",r.removed?r.symbol+" → "+ticker(r.removed):"None");
  add("After removal",r.stress.quote?path(r.symbol,r.stress.quote):"No confirmed exit");
  const raw=el("raw");raw.replaceChildren();
  for(const [i,b] of [r.sdf,r.lobstr].entries()){
    const label=i?"LOBSTR":"SDF",p=document.createElement("p");
    if(b){
      const a=document.createElement("a");
      a.textContent=label+" · ledger "+b.ledger+" · requery ↗";
      a.href=routeQuery(r.symbol,b.amount).replace("horizon.stellar.org",b.host);
      a.target="_blank";a.rel="noreferrer";p.append(a);
      if(!b.routes.length)p.append(" · No paths");
      for(const q of b.routes){
        const line=document.createElement("span");
        line.textContent=path(r.symbol,q)+" · "+q.out;
        p.append(line);
      }
    }else p.textContent=label+" unavailable";
    raw.append(p);
  }
}
function draw(){
  if(!screen)return;
  for(const k of ["base","shock"])el(k).setAttribute("aria-pressed",String((k==="base")===(mode==="base")));
  for(const key of ["PASS","REJECT","HOLD"])text(key.toLowerCase(),String(screen.rows.filter(r=>r[mode].decision===key).length));
  const robust=screen.rows.filter(r=>r.base.decision==="PASS"&&r.stress.decision==="PASS");
  text("resilient",robust.length+" of "+screen.rows.length+" assets cover $"+screen.requestedUSD+" in both scenarios. Select a ticker to inspect its limit.");
  const list=el("list");
  const q=input("search").value.toUpperCase().trim(),filter=input("filter").value;
  const sorted=screen.rows.filter(r=>r.symbol.includes(q)&&(!filter||r[mode].decision===filter))
    .sort((a,b)=>Number(b[mode].limit??-1)-Number(a[mode].limit??-1));
  const picked=sorted.find(r=>r.symbol===selected)??sorted[0];
  el("empty").hidden=!!picked;
  el("detail").hidden=!picked;
  if(picked){selected=picked.symbol;detail(picked)}
  list.replaceChildren();
  for(const row of sorted){
    const tr=document.createElement("tr");
    const cell=(value:string)=>{const td=document.createElement("td");td.textContent=value;tr.append(td);return td};
    const btn=document.createElement("button");
    btn.textContent=row.symbol;
    btn.setAttribute("aria-pressed",String(row.symbol===selected));
    btn.onclick=()=>{
      list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed","false");
      btn.setAttribute("aria-pressed","true");
      selected=row.symbol;detail(row);
    };
    cell("").append(btn);cell(row[mode].limit??(row[mode].decision==="REJECT"?"No path":"Unknown"));cell(row[mode].decision).dataset.result=row[mode].decision;
    list.append(tr);
  }
}
function timestamp(){
  if(!screen)return;
  const left=until-Math.floor(Date.now()/1000);
  text("mode",(left>0?"Live · "+left+"s left":until?"Expired · replay only":"Signed replay")+" · "+fmt(screen.report.completed));
}
setInterval(timestamp,1000);
function busy(state:boolean){
  for(const key of ["loan","live","saved","shock","base","dl","csv","at","above"]) input(key).disabled=state||(!screen&&!["live","saved"].includes(key));
}
async function refresh(source:"live"|"saved"|"amount"){
  const id=++revision;
  busy(true);
  text("status",source==="live"?"Requesting both providers for 47 assets. Previous results remain below until verified.":"Checking signed data…");
  try{
    const r=source==="live"?await SplitProof.depth(loan()):await SplitProof.replayDepth(
      source==="saved"?await fetch("./depth.json").then(r=>r.json()):screen?.report,loan());
    if(id!==revision)return;
    // An amount change is a replay, even if the user started from the live tab.
    until=r.mode==="live"?r.expiresAt:0;
    screen={...r,mode:"replay"};
    const n=r.rows.filter(t=>t.sdf&&t.lobstr).length;
    text("status","Signature verified · Both providers answered for "+n+"/47. Hold means evidence is incomplete or inconsistent.");
    timestamp();draw();
  }catch{
    text("status","Verification failed. "+(screen?"Keeping the previous signed screen as a replay.":"No results available."));
    until=0;timestamp();
    if(!screen)text("mode","Unavailable");
    if(screen){setLoan(screen.requestedUSD);draw();}
  }finally{if(id===revision)busy(false)}
}
function save(name:string,type:string,content:string){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
el("dl").onclick=()=>{if(screen)save("depth-"+screen.report.completed+".json","application/json",JSON.stringify(screen.report,null,2))};
el("csv").onclick=()=>{
  if(!screen)return;
  const lines=["snapshot_utc,symbol,lot_usd,request_usd,sdf_ledger,lobstr_ledger,confirmed_usdc,cap_usd,base,removed_hop,stress_usdc,stress_cap_usd,stress,backup_required,backup_required_cap_usd,base_uncovered_usd,stress_uncovered_usd,min_usdc,extra_backup_usdc"];
  for(const r of screen.rows){
    const plan=listing(r,screen.requestedUSD);
    lines.push([fmt(screen.report.completed),r.symbol,50,screen.requestedUSD,r.sdf?.ledger,r.lobstr?.ledger,
    r.base.quote?.out,r.base.limit,r.base.decision,r.removed,r.stress.quote?.out,r.stress.limit,r.stress.decision,plan.decision,plan.limit,plan.base.uncovered,plan.stress.uncovered,plan.minimum,plan.stress.additional].join(","));
  }
  save("decisions-"+screen.report.completed+".csv","text/csv",lines.join("\r\n"));
};
el("loan").onchange=()=>void refresh("amount");
el("filter").onchange=draw;el("search").oninput=draw;
el("base").onclick=()=>{mode="base";draw()};
el("shock").onclick=()=>{mode="stress";draw()};
el("live").onclick=()=>void refresh("live");
el("saved").onclick=()=>{
  setLoan("3.50");input("search").value=input("filter").value="";selected="SPY";mode="base";void refresh("saved");
};
void refresh("saved");
