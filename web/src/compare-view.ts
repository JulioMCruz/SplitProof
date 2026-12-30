import {comparisons,comparison} from "./comparison.ts";
const container = document.getElementById("compare")!;
const controls = container.querySelector(".compare-tabs")!;
const field = (id:string)=>document.getElementById("compare-"+id)!;
const usd = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
function show(index:number) {
  const row = comparison(index);
  Array.from(controls.children).forEach((b,i)=>b.setAttribute("aria-pressed",String(i===index)));
  const price = usd.format(row.cents/100);
  field("feeds").textContent = price+" / "+price;
  field("math").textContent = "10 "+row.symbol+" × "+row.shares+" × "+price+" = "+usd.format(row.value/100);
  field("baseline").textContent = row.symbol==="IBM"?"20% price guard":"Unprotected pool";
  field("control").textContent = row.control;
  field("result").textContent = row.guarded;
  field("link").setAttribute("href","https://stellar.expert/explorer/testnet/tx/"+row.hash);
  field("note").textContent = row.symbol==="IBM" ?
    "IBM fell from $290.23 to $226.37. A blanket 20% pause also stops a legitimate liquidation." :
    "SanDisk split 8 for 1. Both feeds can agree while the price and share count refer to different sides of the split.";
}
comparisons.forEach((row,index)=>{
  const button = document.createElement("button");
  button.type="button";
  button.textContent=row.label;
  button.addEventListener("click",()=>show(index));
  controls.append(button);
});
show(0);
