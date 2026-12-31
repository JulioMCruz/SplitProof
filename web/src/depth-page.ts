import {SplitProof,type Candidate} from "../../sdk/src/index.ts";
import {routeQuery} from "./exit-model.ts";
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
function detail(r:Row){
  const current=r[mode],d=el("paths");
  d.replaceChildren();
  text("symbol",r.symbol);
  text("lot",(r.sdf?.amount??r.lobstr?.amount??"—")+" "+r.symbol+" · "+current.reason);
  text("verdict",current.decision);
  el("verdict").dataset.result=current.decision;
  const add=(name:string,s:string)=>{
    const k=document.createElement("dt"),v=document.createElement("dd");
    k.textContent=name;v.textContent=s;d.append(k,v);
  };
  add("Confirmed path",r.base.quote?path(r.symbol,r.base.quote):"—");
  add("Quoted USDC",r.base.quote?.out??"—");
  add("Limit in USD",r.base.limit??"—");
  add("After removal",r.stress.quote?path(r.symbol,r.stress.quote):"No confirmed exit");
  add("Quoted USDC",r.stress.quote?.out??"—");
  add("New limit in USD",r.stress.limit??"—");
  text("change",r.removed?
    "Remove all "+r.symbol+" → "+ticker(r.removed)+" paths. "+r.base.decision+" → "+r.stress.decision+" at $"+loan()+".":current.reason);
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
    cell("").append(btn);cell(row[mode].limit??"—");cell(row[mode].decision).dataset.result=row[mode].decision;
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
  for(const key of ["loan","live","saved","shock","base","dl","csv"]) input(key).disabled=state||(!screen&&!["live","saved"].includes(key));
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
    if(screen)input("loan").value=screen.requestedUSD;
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
  const lines=["snapshot_utc,symbol,lot_usd,request_usd,sdf_ledger,lobstr_ledger,confirmed_usdc,cap_usd,base,removed_hop,stress_usdc,stress_cap_usd,stress"];
  for(const r of screen.rows)lines.push([fmt(screen.report.completed),r.symbol,50,screen.requestedUSD,r.sdf?.ledger,r.lobstr?.ledger,
    r.base.quote?.out,r.base.limit,r.base.decision,r.removed,r.stress.quote?.out,r.stress.limit,r.stress.decision].join(","));
  save("decisions-"+screen.report.completed+".csv","text/csv",lines.join("\r\n"));
};
el("loan").onchange=()=>void refresh("amount");
el("filter").onchange=draw;el("search").oninput=draw;
el("base").onclick=()=>{mode="base";draw()};
el("shock").onclick=()=>{mode="stress";draw()};
el("live").onclick=()=>void refresh("live");
el("saved").onclick=()=>{
  input("loan").value="3.50";input("search").value=input("filter").value="";selected="SPY";mode="base";void refresh("saved");
};
void refresh("saved");
