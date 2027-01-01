import {examples} from "./pool-reader.ts";
import {matrix} from "./permissions.ts";
import {replayMandate, confirmMandate, signer, type MandateRun} from "./mandate-proof.ts";
import "./permission-view.css";
const el=(id:string)=>document.getElementById(id)!;
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,text:string)=>{
 const n=document.createElement(tag); n.textContent=text;return n;
};
function link(text:string,url:string){
 const a=make("a",text+" ↗");a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a;
}
const explorer=(id:string,network="testnet")=>"https://stellar.expert/explorer/"+network+"/"+(id.startsWith("C")?"contract/":"account/")+id;
async function get(file:string){
 const r=await fetch("./"+file+".json");
 if(!r.ok)throw Error(file);
 return r.json();
}
const short=(x:string)=>x.slice(0,6)+"…"+x.slice(-5);
async function showMatrix(){
 const [data,...screens]=await Promise.all([get("permissions"),...examples.map(x=>get("pools/screen-"+x.id))]);
 const rows=matrix(data,screens);
 for(const r of rows){
  const box=make("article","");
  const state=[0,1].includes(r.status)?"Active":"Restricted";
  const more=make("details","");
  more.append(make("summary","View authority and methods"),link("Pool "+short(r.pool),explorer(r.pool,"public")),
    link("Admin "+short(r.admin),explorer(r.admin,"public")),
    make("p",r.functions.length?"Admin methods · "+r.functions.join(", "):"Account authorization depends on signers and thresholds."),
    make("p","Pool methods · "+r.routes.join(", ")),make("code","Pool program · "+r.hash));
  if(r.adminHash)more.append(make("code","Administrator program · "+r.adminHash));
  box.append(make("b",r.label),make("span",state+" · Status "+r.status),make("h3",r.kind),make("p",r.consent),more);
  el("pm-grid").append(box);
 }
 el("matrix-status").textContent="Ledger "+data.ledger.toLocaleString("en-US")+" · 4 public pools checked · SplitProof has read access only";
}
async function showMandate(){
 const run:MandateRun=await get("mandate");
 const {operator,borrower,pool,gate}=replayMandate(run);
 const status=el("mandate-check"),button=el("verify-mandate") as HTMLButtonElement;
 const tx=(label:string,caption:string)=>{
  const step=run.steps.find(x=>x.label===label)!;
  return link(caption,"https://stellar.expert/explorer/testnet/tx/"+step.hash);
 };
 const cards=[
  ["Before","Direct loan","The original administrator lent before the gate existed.","direct_before","1 tUSD paid"],
  ["Delegated","Three routes blocked","Direct, allowance and flash borrowing returned Blend error 1206. Status updates returned 1204.","blocked","Check refusals"],
  ["One draw","53.4448539 tUSD","One unit over paid zero. The exact request paid once. The pool froze again in that transaction.","paid","Check transfer"],
  ["Returned","Direct loan restored","The gate retired. The administrator accepted control and explicitly reopened the pool.","direct_after","1 tUSD paid"]
 ];
 for(const [phase,title,body,key,cta] of cards){
  const box=make("article","");
  box.append(make("span",phase),make("h3",title),make("p",body),tx(key,cta));
  el("pm-steps").append(box);
 }
 for(const [name,value] of Object.entries({operator,borrower,pool,gate}))
  el("mandate-ids").append(link(name+" · "+value,explorer(value)));
 for(const step of run.steps){
  const item=make("li","");
  item.append(tx(step.label,step.label.replaceAll("_"," ")+" · "+(signer(run,step.label)===operator?"Operator":"Borrower")+" · "+step.ledger.toLocaleString("en-US")));
  el("mandate-links").append(item);
 }
 const local="37 signatures verified locally · Two signers · Oracle unchanged · Final debt zero";
 status.textContent=local;
 button.disabled=false;
 button.onclick=async()=>{
  button.disabled=true;
  status.textContent="Checking transaction results with Stellar testnet…";
  try{const count=await confirmMandate(run);status.textContent=count+" of 37 confirmed on Stellar testnet · Control returned · Debt repaid"}
  catch{status.textContent=local+". Network confirmation incomplete. Try again."}
  finally{button.disabled=false}
 };
}
showMatrix().catch(()=>{el("matrix-status").textContent="Authority records unavailable. No delegation established."});
showMandate().catch(()=>{el("mandate-check").textContent="Could not validate the saved handover. Do not rely on this record."});
