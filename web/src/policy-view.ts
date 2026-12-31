import {replayPolicy,verifyPolicy,type PolicyRun} from "./policy-receipts.ts";
const button=document.querySelector<HTMLButtonElement>("#verify-policy")!;
const status=document.getElementById("policy-status")!;
const table=document.querySelector<HTMLTableSectionElement>("#policy-log")!;
const highlights:[number,string,string][]=[
 [3,"Direct, allowance and flash requests","All three blocked"],
 [5,"Same signer twice","No quorum"],
 [8,"Wallet requests $35","Above limit"],
 [9,"Wallet requests $4","Lent and gate closed"],
 [10,"Treasury requests $1","Combined debt too high"],
 [12,"Repeat prior approval","Replay blocked"],
 [13,"Quote aged 69 seconds","Credit expired"],
 [14,"Wallet returns $4","Principal accepted"],
 [16,"Fresh votes from both witnesses","Treasury borrowed $1"],
 [17,"Treasury returns $1","0.0000003 debt left"]
];
async function setup(){
 const run:PolicyRun=await fetch("./pool-policy.json").then(r=>r.json());
 await replayPolicy(run);
 for(const [i,action,decision] of highlights){
   const row=table.insertRow();
   row.insertCell().textContent=action;
   row.insertCell().textContent=decision;
   const a=document.createElement("a");
   a.href="https://stellar.expert/explorer/testnet/tx/"+run.steps[i].hash;
   a.target="_blank";a.rel="noreferrer";
   a.textContent="Tx "+(i+1)+" ↗";
   row.insertCell().append(a);
 }
 status.textContent="Signatures checked. Verify the transfers and pool administrator on Stellar.";
 button.disabled=false;
 button.onclick=async()=>{
   button.disabled=true;
   status.textContent="Reading Stellar testnet…";
   try{
     const n=await verifyPolicy(run,i=>status.textContent="Checking transaction "+i+" of 19…");
     status.textContent=n+" transactions verified on Stellar testnet. The pool closed after each loan.";
   }catch{
     status.textContent="Could not confirm the full recording on Stellar. Retry or inspect individual receipts.";
   }finally{button.disabled=false}
 };
}
setup().catch(()=>status.textContent="Recording could not be verified. Download the receipts to inspect them.");
