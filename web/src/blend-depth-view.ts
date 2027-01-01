import { prepareHandoff, resetHandoff } from "./handoff.ts";
import { depthTest } from "./blend-depth.ts";
import { decimal, units } from "../../sdk/src/exit-model.ts";
import p from "./blend-depth-sample.json" with {type:"json"};
import "./blend-depth.css";


const el = (key: string) => document.getElementById("depth-" + key)!;
const input = (key:string) => el(key) as HTMLInputElement;
const save = el("save") as HTMLButtonElement;
const number = new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const pct = (bps:number) => Number((bps/100).toFixed(2))+"%";
let exportText = "";
function draw() {
  resetHandoff();
  const cut = Number(input("cut").value);
  el("pct").textContent = pct(cut);
  input("cut").setAttribute("aria-valuetext",pct(cut));
  save.disabled = true;
  el("rows").replaceChildren();
  el("threshold").textContent = "";
  try {
    const account = p.book.positions[Number(input("who").value)].account;
    const data = depthTest(p.book,account,input("ask").value,cut);
    const {reference:r,scenario:s,firstRejectedBps:edge} = data;
    for (const [key,label] of [["valuation","Collateral cap"],["together","Joint quote"],["accountRoom","Account room"],["sharedRoom","Group room"],["proposed","Offer"]] as const) {
      const row = document.createElement("tr");
      for(const text of [label,number.format(Number(r[key])),number.format(Number(s[key]))]) {
        const cell = document.createElement(row.children.length ? "td":"th");
        cell.textContent = text;
        row.append(cell);
      }
      el("rows").append(row);
    }
    el("threshold").textContent = edge === 0 ? "Already above the recorded limit." :
      edge === null ? "Fits even at a 99% cut." : "First reduction at " + pct(edge) + " less joint liquidity.";
    el("result").textContent = s.decision === "HOLD" ? "Pause lending · " + s.deficit + " USDC shortfall" :
      s.decision === "LIMIT" ? (s.constrainedBy === "ACCOUNT" ? "Account limit" : "Shared limit") + " · Reduce to " + s.proposed + " USDC" :
      "Fits both limits · " + decimal(units(s.requested)) + " USDC";
    exportText = JSON.stringify({kind:"splitproof-depth-v1",ledger:p.ledger,snapshotHash:p.snapshotHash,book:{...p.book,shockBps:0},...data},null,2);
    save.disabled = false;
    prepareHandoff(Number(input("who").value),s.requested,cut,p.snapshotHash);
  } catch {
    el("result").textContent = "Enter a positive amount with up to 9 whole and 7 decimal digits.";
  }
}
for (const key of ["cut","ask","who"]) el(key).addEventListener("input",draw);
for(const b of document.querySelectorAll<HTMLButtonElement>("#depth [data-bps]"))
  b.onclick=()=>{input("cut").value=b.dataset.bps!;draw()};
save.onclick=()=>{
  const url=URL.createObjectURL(new Blob([exportText],{type:"application/json"}));
  const a=document.createElement("a"); a.href=url; a.download="splitproof-depth.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
draw();
