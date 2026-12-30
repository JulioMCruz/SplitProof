import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./operators.css";
import "./mainnet-page.css";
import "./workspace.css";
import saved from "./mainnet-case.json" with {type:"json"};
import run from "./recovery-run.json" with {type:"json"};
import audit from "./session-audit.json" with {type:"json"};
import {STOCKS} from "./stocks.ts";
import {validateRun,verifyRecovery} from "./recovery-check.ts";
import {verifyCase} from "./mainnet-case.ts";
import {recoveryImpact} from "./recovery-impact.ts";

const el=(id:string)=>document.getElementById(id)!;
const anchor=(id:string)=>el(id) as HTMLAnchorElement;
const utc=(time:number)=>new Date(time*1000).toISOString().slice(11,19);
const usd=(amount:number)=>amount.toLocaleString("en-US",{style:"currency",currency:"USD"});
const first=saved.market.swaps[0], seconds=validateRun(run);
// Regression-checked against Blend's debt rate in mainnet_stock.rs.
const shortfall=16848.42;
const events=[
  {label:"Feed paused",event:saved.pause,info:"The issuer pauses updates. Each token still represents one share."},
  {label:"Split scheduled",event:saved.split,info:"The issuer announces an eight-for-one split effective at 14:30 UTC."},
  {label:"Split takes effect",event:{time:saved.split.effective,hash:saved.split.hash},info:"The old $755.16 share price times 80 shares implies $60,412.80 in collateral. Both pools receive the same $20,000 request."},
  {label:"First sampled swap",event:first,info:"A trader pays 142.893294 USDG for about 0.199805 SNDK. At that rate, ten tokens cover "+usd(first.priceMicros/1e6*10)+" of debt."},
  {label:"Feed resumes",event:saved.resume,info:"The issuer resumes updates. The results below use the earlier swap price, held fixed to isolate the lending decision."}
];
function show(i:number){
  const {event,info}=events[i];
  Array.from(el("events").children).forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
  el("explain").textContent=info;
  anchor("receipt").href="https://robinhoodchain.blockscout.com/tx/"+event.hash;
  el("receipt").textContent=i===2?"View split terms ↗":"View transaction ↗";
  el("debt").textContent=i<2?"Pending":"Approved";
  el("decision").textContent=i<2?"Pending":i===2?"Price withheld":"Refused";
  el("control-principal").textContent=i<2?"$4,000":"$24,000";
  el("safe-principal").textContent=i<3?"$4,000":"$4,500";
  el("control").textContent=i<3?"—":usd(shortfall);
  el("safe").textContent=i<3?"—":"$0";
  el("small-loan").textContent=i<3?"A post-split trade is needed to measure the shortfall in this replay.":"The protected pool also approved a separate $500 request once the inputs agreed.";
}
events.forEach(({label,event},i)=>{
  const button=document.createElement("button"), stamp=document.createElement("strong");
  stamp.textContent=utc(event.time);
  button.append(stamp,label);
  button.onclick=()=>show(i);
  el("events").append(button);
});
show(3);
anchor("stellar").href="https://stellar.expert/explorer/public/tx/"+saved.stellar.tx;
el("assets").textContent=run.tokens.length+" entries";
el("elapsed").textContent=seconds+" s";
el("repeat").textContent=String(run.repeat.recovered);
const fees=run.steps.filter(s=>s.label==="recovered").reduce((sum,s)=>sum+s.stroops,0);
el("fees").textContent=(fees/1e7).toFixed(7)+" test XLM";
const testnet="https://stellar.expert/explorer/testnet/tx/";
anchor("guard-upload").href=testnet+run.steps[0].hash;
el("guard-hash").textContent="SHA-256 · "+run.code;
const qqq=STOCKS.find(s=>s.symbol==="QQQ")!.stellar;
run.batches.forEach(({tokens,retry},i)=>{
  const a=document.createElement("a");
  a.href=testnet+retry.hash;
  a.textContent="Batch "+(i+1)+(tokens.includes(qqq)?" · QQQ":"")+" · +"+(retry.confirmedAt-run.attempt)+"s ↗";
  el("batches").append(a);
});
for(const step of run.steps){
  const li=document.createElement("li"), a=document.createElement("a");
  a.href=testnet+step.hash;
  a.textContent=step.label+" · ledger "+step.ledger+" · "+utc(step.time)+" UTC · "+(step.stroops/1e7).toFixed(7)+" XLM ↗";
  li.append(a);
  el("transactions").append(li);
}
const online=el("online") as HTMLInputElement;
function update(){
  const scenario=recoveryImpact(seconds,online.checked);
  const {before,after}=scenario;
  el("before").textContent=String(before.falsePauses);
  el("after").textContent=String(after.falsePauses);
  el("coverage").textContent=(100*after.available/after.minutes).toFixed(2)+"%";
  el("gaps").textContent=after.available+" of "+after.minutes+" minutes available. "+after.missed+" price gaps above 0.50% still pass.";
  anchor("bundle").href=URL.createObjectURL(new Blob([JSON.stringify({saved,run,scenario,audit},null,2)],{type:"application/json"}));
}
online.onchange=()=>{URL.revokeObjectURL(anchor("bundle").href);update()};
update();
for(const [date,d] of Object.entries(audit.days)){
  const row=document.createElement("p");
  row.textContent=date+" · "+d.eligible+"/"+d.minutes+" eligible · "+d.withinFive+" within five minutes · "+d.above50bps+" gaps above 0.50% · "+d.meanBps.toFixed(2)+" bps mean absolute error";
  el("audit").append(row);
}
const verify=el("verify") as HTMLButtonElement;
verify.onclick=async()=>{
  verify.disabled=true;
  const status=el("status");
  let phase="Mainnet";
  try {
    status.textContent="Reading issuer, swap and Stellar records…";
    const live=await verifyCase(saved);
    phase="Recovery";
    const count=await verifyRecovery(run,n=>{status.textContent="Mainnet matched. Checked "+n+" of "+run.steps.length+" testnet receipts…"});
    status.textContent="Mainnet records matched at Stellar ledger "+live.ledger+". Verified "+count+" testnet receipts and eight source blocks.";
  } catch {
    status.textContent=phase+" check incomplete. Records may differ or a public endpoint may be unavailable. Saved data remains on screen. Retry with npm run verify:mainnet.";
  } finally {verify.disabled=false}
};
