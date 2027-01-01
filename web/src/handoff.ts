import { exampleIntent, fetchProposal, type ProposalFile } from "../../sdk/src/proposal.ts";
import { signAdvisory, verifyAdvisory, type DeskOrder } from "../../sdk/src/advisory.ts";
import { depthTest } from "./blend-depth.ts";

const button=(id:string)=>document.querySelector<HTMLButtonElement>("#desk-"+id)!;
const sign=button("sign"), live=button("live");
const message=document.querySelector("#desk-message")!;
const ready=document.querySelector<HTMLElement>("#desk-ready")!;
let revision=0;
let timer:number|undefined;
let pair:Promise<CryptoKeyPair>|undefined;
const download=(name:string,data:string)=>{
  const url=URL.createObjectURL(new Blob([data],{type:"text/plain"}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export function resetHandoff() {
  revision++;
  clearTimeout(timer);
  ready.hidden=true;
  message.textContent="";
  sign.disabled=live.disabled=true;
  sign.textContent="Sign recorded scenario";
  live.textContent="Read current balances";
}
export function prepareHandoff(index:number, amount:string, cutBps:number, snapshot:string) {
  const request = async (mode:"example"|"live")=>{
    resetHandoff();
    const id=revision;
    const current=()=>revision===id;
    const fail=(e:unknown)=>{
      if(!current())return;
      resetHandoff();
      message.textContent="No active decision · "+(e instanceof Error?e.message:"Unable to verify");
      prepareHandoff(index,amount,cutBps,snapshot);
    };
    message.textContent="Checking the issuer signature and order…";
    try {
      const reference=crypto.randomUUID().replaceAll("-","");
      const order:DeskOrder={intent:{...exampleIntent(index),amount,mode,reference},cutBps};
      const {file}=await fetchProposal(order.intent);
      if(!current())return;
      const p=file.proposal;
      if(mode==="example" && p.snapshotHash!==snapshot) throw Error("Recorded book changed");
      const {scenario}=depthTest(p.book,order.intent.account,amount,cutBps);
      const effect=scenario.proposed==="0.0000000"?"Pause":(scenario.decision==="LIMIT"?"Reduce to ":"Accept ")+scenario.proposed+" USDC";
      const context=(mode==="example"?"Recorded":"Mainnet read")+" · Ledger "+p.ledger.toLocaleString("en-US")+" · Simulated cut "+cutBps/100+"% · "+effect;
      const commit=async(source:ProposalFile)=>{
        sign.disabled=live.disabled=true;
        pair??=crypto.subtle.generateKey("Ed25519",false,["sign","verify"]) as Promise<CryptoKeyPair>;
        const key=await pair;
        const spki=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("spki",key.publicKey))));
        const receipt=await signAdvisory(source,order,key.privateKey);
        const result=await verifyAdvisory(receipt,order,spki);
        if(!current())return;
        message.textContent=context+" · "+result.withheld+" USDC withheld · Both signatures verified locally";
        ready.hidden=false;
        button("receipt").onclick=()=>download("receipt.json",JSON.stringify(receipt,null,2));
        button("order").onclick=()=>download("order.json",JSON.stringify(order,null,2));
        button("key").onclick=()=>download("reviewer.spki",spki);
        prepareHandoff(index,amount,cutBps,snapshot);
      };
      if(mode==="example")await commit(file);
      else {
        timer=window.setTimeout(()=>fail(Error("Live order expired. Read again.")),Math.max(0,p.expiresAt*1000-Date.now()));
        message.textContent=context+" · Expires "+new Date(p.expiresAt*1000).toLocaleTimeString()+" · The table above stays historical.";
        sign.textContent="Sign current recommendation";
        sign.disabled=live.disabled=false;
        sign.onclick=()=>{void commit(file).catch(fail)};
        live.textContent="Cancel live review";
        live.onclick=()=>{resetHandoff();prepareHandoff(index,amount,cutBps,snapshot)};
      }
    }catch(e){fail(e)}
  };
  sign.textContent="Sign recorded scenario";
  live.textContent="Read current balances";
  sign.disabled=live.disabled=false;
  sign.onclick=()=>{void request("example")};
  live.onclick=()=>{void request("live")};
}
