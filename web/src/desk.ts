import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./desk.css";
import "./credit-view.ts";
import "./policy-view.ts";
import {authentic} from "./verify-report.ts";
import {catalog,clock,hold,recovery,routeQuery,sizes,validCoverage,validStudy,type Coverage,type Study} from "./exit-model.ts";
import {factor} from "./watch.ts";

const el=(id:string)=>document.getElementById(id)!;
const button=(id:string)=>el(id) as HTMLButtonElement;
const value=(id:string)=>el(id) as HTMLInputElement;
const cash=(n:number)=>n>0&&n<.01?"<0.01":n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const date=(n:number)=>new Date(n*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
const set=(id:string,line:string)=>{el(id).textContent=line};
const captured=fetch("/desk-snapshot.json").then(r=>r.json()).catch(()=>null);
const opts=el("asset") as HTMLSelectElement;
for(const s of catalog)opts.add(new Option(s.symbol+" · "+s.name,s.symbol));
const initial=new URLSearchParams(location.search).get("asset");
opts.value=initial&&catalog.some(s=>s.symbol===initial)?initial:"SPY";
let usd=50,active:Study|undefined,coverage:Coverage|undefined,serial=0,verified=false,verifiedScan=false;
function save(name:string,doc:unknown){
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:"application/json"}));
 a.download=name+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
async function load(query:string){
 const r=await fetch("/api/markets"+query,{signal:AbortSignal.timeout(65000)});
 if(!r.ok)throw Error("Read failed");
 const doc=await r.json();
 if(!await authentic(doc)||!Number.isSafeInteger(doc.issuedAt)||doc.issuedAt>clock()+10)throw Error("Not authentic");
 return doc;
}
function download(id:string,data:unknown,name:string,ok:boolean){
 button(id).disabled=!ok;button(id).onclick=ok?()=>save(name,data):null;
}
for(const n of sizes){
 const b=document.createElement("button");b.type="button";b.textContent="$"+n.toLocaleString("en-US");b.dataset.size=String(n);
 b.onclick=()=>{usd=n;paint()};el("sizes").append(b);
}
function mark(){
 if(!active)return;
 const t=clock(),a=active;
 const age=t-a.started;
 const current=verified&&age>=0&&age<60&&(!a.ref||t-a.ref.at<300);
 const label=verified?(current?"Signed · "+(60-age)+"s left":"Signed · Expired · Historical only"):"Live check unavailable · Recorded example only";
 set("status",label+" · "+date(a.completed)+(a.reason?" · "+a.reason:""));
 el("repeat").hidden=!current||!!a.reason;
}
function paint(){
 for(const b of el("sizes").querySelectorAll("button"))b.setAttribute("aria-pressed",String(Number(b.dataset.size)===usd));
 const s=active;
 el("analysis").hidden=!s||!!s.reason;
 if(!s)return;
 mark();
 if(s.reason||!s.ref)return;
 const ltv=parseInt(value("ltv").value),selected=s.sales.find(a=>a.usd===usd)!;
 const result=recovery(selected,ltv),owed=ltv*usd/100;
 const answer=selected.state==="no-route"?"No route":"Read failed";
 const output=Number(selected.out);
 set("loan","$"+cash(owed));set("qty",selected.units+" "+s.symbol+" · "+ltv+"% LTV");
 set("proceeds",result?cash(output)+" USDC":answer);
 set("pct",result?(result.percent===0&&output?"<0.01":result.percent)+"% of debt":"Recovery unknown");
 set("gap",result?"$"+cash(result.shortfall):"Unknown");
 const total=Math.max(usd,output);
 for(const [id,n] of [["ref",usd],["loan",owed],["sale",output]] as const){
   el(id+"-bar").setAttribute("width",String(n*500/total));
   set(id+"-total",id==="sale"&&!result?"—":"$"+cash(n));
 }
 const path=[s.symbol,...selected.via.map(x=>x.split(":")[0]),"USDC"].join(" → ");
 set("route",result?path+" · "+selected.out+" USDC quoted at "+date(selected.at):
 selected.state==="no-route"?"Horizon returned no path for this size. Recovery is unknown.":"The route check failed. Retry before drawing conclusions.");
 set("basis","External bid $"+cash(Number(s.ref.bid))+" per token · "+date(s.ref.at)+". USDC at par. Prices, counts and routes are sampled separately. Refresh before deciding.");
 const body=el("exit-rows") as HTMLTableSectionElement;body.replaceChildren();
 for(const sale of s.sales){
   const row=body.insertRow(),r=recovery(sale,ltv);
   row.dataset.active=String(sale.usd===usd);
   for(const item of ["$"+sale.usd.toLocaleString("en-US"),sale.units,r?sale.out:sale.state==="no-route"?"No route":"Read failed",r?(r.percent===0?"<0.01":r.percent)+"%":"—"])row.insertCell().textContent=item;
 }
 (el("repeat") as HTMLAnchorElement).href=routeQuery(s.symbol,selected.units);
}
async function request(){
 const version=++serial,symbol=opts.value;
 active=undefined;verified=false;button("save").disabled=true;el("repeat").hidden=true;paint();
 button("update").disabled=true;set("status","Checking "+symbol+" · four Stellar routes…");
 try{
   const doc=await load("?asset="+symbol);
   if(version!==serial)return;
   if(!validStudy(doc,symbol)||doc.completed>doc.issuedAt||doc.issuedAt-doc.completed>10)throw Error();
   active=doc;verified=true;
 }catch{
   const doc=(await captured)?.exits.find((s:Study)=>s.symbol===symbol);
   if(version!==serial)return;
   if(doc&&validStudy(doc,symbol))active=doc;
 }
 if(!active)set("status","Unable to verify "+symbol+". No results shown.");
 download("save",active,symbol+"-exit",verified);button("update").disabled=false;paint();
}
function pick(symbol:string){
 opts.value=symbol;
 history.replaceState(null,"","?asset="+symbol);
 void request();
}
opts.onchange=()=>pick(opts.value);
button("update").onclick=request;
value("ltv").onchange=paint;
function monitor(){
 const s=coverage;if(!s)return;
 const body=el("assets") as HTMLTableSectionElement;
 body.replaceChildren();
 const filter=value("filter").value,term=value("search").value.trim().toUpperCase();
 const full=s.pools.every(p=>p.ledger>0);
 const available=s.rows.filter(r=>r.feeds.some(f=>f.state==="returned")).length;
 const checked=s.rows.filter(r=>r.feeds.length&&r.feeds.every(f=>f.state!=="unavailable")).length;
 const controls=s.controls.filter(r=>r.state==="returned").length;
 const listed=s.rows.filter(r=>s.pools.some(p=>p.reserves.includes(r.id))).length;
 const n=new Set(s.pools.map(p=>p.oracle).filter(Boolean)).size;
 set("summary",(full?listed+" of 47 listed":"Pool scan incomplete")+" · "+n+" oracle"+(n===1?"":"s")+" · "+controls+"/"+s.controls.length+
 " reserve quotes · "+available+" token quotes in "+checked+" complete checks · "+s.rows.filter(r=>r.level==="match").length+" matching share counts.");
 set("scan-state",(verifiedScan?"Signed screen":"Recorded example · Live screen unavailable")+" · "+date(s.completed)+" · "+(verifiedScan&&clock()-s.started<300?"At scan time":"Historical only"));
 for(const [i,r] of s.rows.entries()){
   if(!(r.symbol+" "+catalog[i].name).toUpperCase().includes(term))continue;
   if(filter==="review"&&r.level==="match"||filter==="amm"&&!r.amms||
     filter==="absent"&&(!r.feeds.length||!r.feeds.every(f=>f.state==="104"||f.state==="none"))||
     filter==="adjusted"&&(!r.count||r.count.now==="1000000000000000000"))continue;
   const row=body.insertRow(),b=document.createElement("button"),c=row.insertCell();
   b.className="textlink";b.textContent=r.symbol;b.title=catalog[i].name;
   b.onclick=()=>{pick(r.symbol);opts.focus({preventScroll:true});el("workspace").scrollIntoView()};
   c.append(b);
   const note=document.createElement("small");note.textContent=catalog[i].name.slice(0,25);c.append(note);
   const stop=hold(r.ref,r.count,s.completed);
   const price=r.ref?(stop?"Hold":"$"+cash(Number(r.ref.bid))):"Unavailable";
   for(const word of [price,r.count?factor(BigInt(r.count.now)):"—",r.level,String(r.amms??"—"),
   r.feeds.map(f=>f.state==="104"?"#104":f.state).join(" / ")||"—",full?s.pools.filter(p=>p.reserves.includes(r.id)).length+" / 2":"—"]){
      const td=row.insertCell();td.textContent=word;
   }
   row.cells[1].title=stop||date(r.ref!.at);
   row.cells[3].title="Registry: "+r.registry;
   row.cells[3].dataset.risk=r.level!=="match"?"yes":"no";
 }
 set("matches",body.rows.length+" of 47");
}
async function refresh(){
 button("recheck").disabled=true;button("download-scan").disabled=true;
 set("scan-state","Reading 47 assets and two pool contracts…");
 try{
   const doc=await load("");
   if(!validCoverage(doc)||doc.completed>doc.issuedAt||doc.issuedAt-doc.completed>10)throw Error();
   coverage=doc;verifiedScan=true;
 }catch{
   verifiedScan=false;
   const saved=(await captured)?.coverage;
   coverage=saved&&validCoverage(saved)?saved:undefined;
 }
 button("recheck").disabled=false;
 if(!coverage){el("assets").replaceChildren();set("summary","");set("scan-state","Screen unavailable.");return}
 download("download-scan",coverage,"stellar-screen",verifiedScan);monitor();
}
value("search").oninput=monitor;value("filter").onchange=monitor;
button("recheck").onclick=refresh;
value("day").value=new Date().toISOString().slice(0,10);
button("archive").onclick=async()=>{
 const day=value("day").value;
 try{
   const doc=await load("?day="+encodeURIComponent(day));
   if(doc.kind!=="daily-screen-v1"||doc.day!==day||!validCoverage(doc.coverage)||doc.exits.length!==3||
    !doc.exits.every((s:Study,i:number)=>validStudy(s,["SPY","QQQ","NVDA"][i])))throw Error();
   save(day+"-screen",doc);set("archive-state","Verified · "+day);
 }catch{set("archive-state","No verified archive for this date. Scheduled at 16:12 UTC.")}
};
void request();void refresh();
setInterval(()=>{mark();if(coverage&&clock()-coverage.started>=300&&!button("recheck").disabled&&!el("scan-state").textContent?.includes("Historical"))monitor()},1000);
