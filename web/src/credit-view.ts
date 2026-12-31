import {replayExit,verifyExit,type ExitRun} from "./exit-receipts.ts";
const status=document.getElementById("proof-status")!;
const button=document.getElementById("prove") as HTMLButtonElement;
const body=document.getElementById("decisions") as HTMLTableSectionElement;
const names=["Control · $35","Protected · $35","Protected · $4","Add $1","Add $1 again","Return $4","Return $35"];
async function recording(){
 const run:ExitRun=await (await fetch("/exit-loan.json")).json();
 const {rows,cap}=await replayExit(run);
 if(cap!==4.3307078||run.report.started!==1798685908)throw Error("Example changed");
 for(const [i,r] of rows.slice(1).entries()){
   const tr=body.insertRow();
   for(const word of [names[i],r.age+"s",r.result==="ExitLimit"?"Over limit":r.result]){
     tr.insertCell().textContent=word;
   }
   const a=document.createElement("a");
   a.href="https://stellar.expert/explorer/testnet/tx/"+r.hash;
   a.target="_blank";a.rel="noreferrer";a.textContent=r.hash.slice(0,5)+" ↗";
   a.setAttribute("aria-label","View "+names[i]+" on Stellar testnet");tr.insertCell().append(a);
 }
 status.textContent="Signed recording checked locally. Verify on Stellar to confirm inclusion.";
 button.disabled=false;
 button.onclick=async()=>{
   button.disabled=true;
   status.textContent="Checking the pool, oracle and credit contract…";
   try{
     const n=await verifyExit(run,n=>status.textContent=n+" of 11 transactions matched…");
     status.textContent=n+" transactions verified on Stellar testnet · Both signatures and all three contracts matched.";
   }catch{
     status.textContent="Live verification incomplete. Only the local recording is confirmed. Retry or inspect the receipts.";
   }finally{button.disabled=false}
 };
}
void recording().catch(()=>{status.textContent="Recording unavailable or invalid. This example could not be verified.";});
