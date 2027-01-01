import {confirmFunded,replayFunded,type FundedRun} from "./funded-check.ts";

const el=(id:string)=>document.getElementById("funded-"+id)!;
const verify=el("verify") as HTMLButtonElement;
const status=el("status");
const cashRows=[
 ["fund60","Buyer deposits","60 tUSD"],
 ["partialB","B draws","42.75 paid"],
 ["overC","C asks for 10","Blocked"],
 ["edgeC","C asks for 8.5500001","Blocked"],
 ["payC","C retries","8.55 paid"],
 ["sellB","B sells 100 tLOT","50 spent"],
 ["lockedRefund","Buyer withdraws","Blocked"],
 ["sellC","C sells 20 tLOT","10 spent"],
 ["finish","Final debt","0 shares"],
];
const riskRows=[
 ["fund70","Buyer deposits","70 tUSD"],
 ["overB","B asks for 53.444854","Blocked"],
 ["payB","B draws","53.4448539 paid"],
 ["repeatB","B tries again","Blocked"],
 ["blockedC","C asks for 0.0000001","Blocked"],
 ["earlyRefund","Buyer withdraws","Blocked"],
 ["repayB","B repays","Debt cleared"],
 ["afterRepay","B reuses slot","Blocked"],
 ["refund70","Buyer withdraws","70 returned"],
];
function present(run:FundedRun,cash:boolean){
 el("cash").setAttribute("aria-pressed",String(cash));
 el("risk").setAttribute("aria-pressed",String(!cash));
 el("case").textContent=cash?
   "B borrows 42.75 and reserves 50 of the buyer’s 60 tUSD. The pool’s risk limit still allows 10.6948539, but the last 10 of buyer cash can back only 8.55 for C.":
   "With a larger deposit, the group limit binds first. B takes all 53.4448539 of available credit. Even with cash left, C cannot borrow a single additional unit.";
 (el("bar").children[0] as HTMLElement).style.width=(cash?100*50/60:100*62.5086011/70)+"%";
 el("allocation").textContent=cash?"B reserved 50  /  C reserved 10 tUSD":"B reserved 62.5086011  /  7.4913989 tUSD unused";
 el("result").textContent=cash?
   "Both borrowers sell. The buyer pays 60 once, receives 120 tLOT and both loans close.":
   "B repays without a sale. Only then can the buyer recover the full 70 tUSD.";
 const body=el("rows");
 body.replaceChildren();
 for(const [label,action,result] of cash?cashRows:riskRows){
   const s=run.steps.find(x=>x.label===label)!;
   const tr=document.createElement("tr");
   for(const text of [action,result]){
     const cell=document.createElement("td");cell.textContent=text;tr.append(cell);
   }
   const link=document.createElement("a");
   link.href="https://stellar.expert/explorer/testnet/tx/"+s.hash;
   link.textContent=s.ledger.toLocaleString("en-US");link.target="_blank";link.rel="noopener";
   const cell=document.createElement("td");cell.append(link);tr.append(cell);body.append(tr);
 }
}
async function load(){
 const res=await fetch("/funded-depth.json");
 if(!res.ok)throw Error("Missing receipts");
 const run:FundedRun=await res.json();
 replayFunded(run);
 present(run,true);
 el("cash").onclick=()=>present(run,true);
 el("risk").onclick=()=>present(run,false);
 status.textContent="23 signed calls checked locally. Verify against Stellar testnet.";
 verify.disabled=false;
 verify.onclick=async()=>{
   verify.disabled=true;
   status.textContent="Checking Stellar testnet…";
   try{
     await confirmFunded(run,n=>{status.textContent=n+" of 23 checked…"});
     status.textContent="23 of 23 confirmed by Stellar testnet. Both rounds ended with zero debt shares.";
   }catch{status.textContent="Network verification incomplete. Try again or replay the saved receipts."}
   finally{verify.disabled=false}
 };
}
export const fundedReady = load().catch(()=>{status.textContent="Could not verify the recorded bid. Reload before relying on this example."});
