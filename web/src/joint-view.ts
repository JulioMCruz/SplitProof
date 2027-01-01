import { replayB, confirmB, gridB, gridHash, type RunB } from "./joint-check.ts";
const el=(id:string)=>document.getElementById("joint-"+id)!;
const network=el("network") as HTMLButtonElement;
const grid=el("grid") as HTMLButtonElement;
const status=el("status"), progress=el("progress");
network.disabled=true;
async function load(){
  const r=await fetch("/joint-depth.json");
  if(!r.ok)throw Error("Unavailable");
  const run:RunB=await r.json();
  const rows=replayB(run);
  rows.forEach((data,i)=>{
    const tr=document.createElement("tr");
    for(const value of [i===5?"Reset":(data.cut/100).toFixed(2)+"%",data.offer]){
      const cell=document.createElement("td");cell.textContent=value;tr.append(cell);
    }
    const td=document.createElement("td"),a=document.createElement("a");
    a.href="https://stellar.expert/explorer/testnet/tx/"+data.hash;
    a.textContent=data.ledger.toLocaleString("en-US")+" ↗";a.rel="noopener";a.target="_blank";
    td.append(a);tr.append(td);el("rows").append(tr);
  });
  status.textContent="8 signatures checked locally · Six results match the SDK";
  network.disabled=false;
  network.onclick=async()=>{
    network.disabled=true;
    status.textContent="Confirming transaction results with Stellar…";
    try{const n=await confirmB(run);status.textContent=n+" of 8 confirmed on Stellar testnet · No loan issued";}
    catch{status.textContent="Stellar confirmation unavailable. Only local checks passed.";}
    finally{network.disabled=false;}
  };
}
load().catch(()=>{status.textContent="Receipt verification failed. Reload to try again.";});
grid.onclick=async()=>{
  grid.disabled=true;
  progress.textContent="Checking saved WASM results…";
  try{
    const response=await fetch("/joint-grid.csv");
    const bytes=await response.arrayBuffer();
    const hex=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    if(!response.ok||hex!==gridHash)throw Error("Reference changed");
    await gridB(new TextDecoder().decode(bytes),n=>{progress.textContent=n+" of 9,901 cuts checked";});
    progress.textContent="9,901 of 9,901 match · 59,406 exact comparisons with local Soroban output";
  }catch{progress.textContent="Comparison incomplete. Check the reference file and retry.";}
  finally{grid.disabled=false;}
};
