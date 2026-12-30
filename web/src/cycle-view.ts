import {stressBook} from "./qqq-book.ts";
import {checkCycle,requestOutcome,type Cycle} from "./quote-cycle.ts";

const byId=(id:string)=>document.getElementById(id)!;
const usd=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const money=(cents:string)=>usd.format(Number(cents)/100);
const time=(seconds:number)=>new Date(seconds*1000).toISOString().slice(11,19);
const explorer="https://stellar.expert/explorer/testnet/tx/";
function cell(title:string,detail:string) {
  const section=document.createElement("div");
  const label=document.createElement("small"),value=document.createElement("b");
  label.textContent=title; value.textContent=detail;
  section.append(label,value);
  return section;
}

export async function renderCycle(){
  const status=byId("cycle-check");
  const controls=Array.from(document.querySelectorAll<HTMLButtonElement>("#cycle-size button"));
  controls.forEach(button=>button.disabled=true);
  try {
    const response=await fetch("/qqq-cycle.json",{signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error();
    const evidence:Cycle=await response.json();
    const {steps,expiry,observedGap,publicationGap}=await checkCycle(evidence);
    const draw=(size:number)=>{
      const book=stressBook(size);
      byId("book-result").textContent="At $"+size.toLocaleString("en-US")+", "+book.fits+" of "+book.positions+
        " positions have enough capacity at the recorded price. After a simulated 8:1 split, the old price makes "+book.staleFits+
        " look eligible. That leaves "+book.flipped+" changed decisions for review.";
      for(const b of controls)b.setAttribute("aria-pressed",String(Number(b.dataset.size)===size));
      byId("cycle-rows").replaceChildren(...steps.map(({issued,age,q,post},i)=>{
        const outcome=requestOutcome(q,size);
        const result=outcome.state==="hold"?"Request paused":outcome.state==="within"?
          money(outcome.differenceCents!)+" left":money(outcome.differenceCents!)+" above limit";
        const row=document.createElement("div");
        row.className="cycle-row";
        row.dataset.result=outcome.state;
        const receipt=document.createElement("a");
        receipt.href=explorer+post.tx;
        receipt.textContent="Price ↗";
        receipt.setAttribute("aria-label","Price receipt at "+time(issued)+" UTC");
        receipt.target="_blank";receipt.rel="noreferrer";
        row.append(cell(time(issued)+" UTC",["Estimate","Price expired","Recovered"][i]),
          cell("Price age",age+"s / 300s"),
          cell("Capacity",q.availableCents===null?"Withheld":money(q.availableCents)),
          cell("Request · $"+size.toLocaleString("en-US"),result),receipt);
        return row;
      }));
    };
    byId("cycle-count").setAttribute("href",explorer+evidence.count.tx);
    byId("cycle-gap").textContent="The first price expired at "+time(expiry)+" UTC. We triggered a price-only update after the hold. A fresh price landed "+publicationGap+"s after expiry. The next signed estimate arrived "+observedGap+"s after the recorded hold. The share count stayed fixed.";
    status.textContent="3 signatures verified · Historical estimates only. The $50,000 check is signed. The $35,000 comparison runs locally.";
    draw(35000);
    byId("cycle-body").hidden=false;
    for(const b of controls){
      b.disabled=false;
      b.onclick=()=>draw(Number(b.dataset.size));
    }
  }catch{
    status.textContent="Recorded QQQ reports could not be verified. Historical amounts are hidden.";
    byId("cycle-body").hidden=true;
  }
}
