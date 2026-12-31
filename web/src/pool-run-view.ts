import {replayPool,verifyPool,type PoolRun} from "./qqq-receipts.ts";

const get=(id:string)=>document.getElementById(id)!;
const button=get("pool-check") as HTMLButtonElement;
const message=get("pool-message");
const base="https://stellar.expert/explorer/testnet/";
const usd=new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fixed=(time:number)=>new Date(time*1000).toISOString().slice(11,19);
const labels=["Opening balance","Above capacity","First draw","Return first draw","Price expired","Repay on hold","New price"];

function render(run:PoolRun){
  const {rows,pool,oracle,recovery,expiry}=replayPool(run);
  get("pool-contract").setAttribute("href",base+"contract/"+pool);
  get("pool-oracle").setAttribute("href",base+"contract/"+oracle);
  const table=document.createElement("table");
  table.setAttribute("aria-label","QQQ loan ledger, test dollars only");
  const columns=["Step","Request","Price age","Pool decision","Debt · tUSD","Receipt UTC"];
  const header=table.createTHead().insertRow();
  columns.forEach(text=>{
    const h=document.createElement("th");
    h.scope="col"; h.textContent=text; header.append(h);
  });
  const body=table.createTBody();
  rows.forEach((r,i)=>{
    const row=body.insertRow();
    row.dataset.state=i===0?"neutral":r.accepted?"ok":"denied";
    const request=r.action===0?"—":(r.action===4?"Borrow ":"Repay ")+r.amount.toLocaleString("en-US");
    const result=i===0?"Funded":!r.accepted?"Refused":r.action===4?"Lent":"Repaid";
    const values=[labels[i],request,r.age+"s",result,usd.format(r.debt)];
    values.forEach((text,n)=>{
      const c=row.insertCell();
      c.dataset.label=columns[n]; c.textContent=text;
    });
    const a=document.createElement("a");
    a.href=base+"tx/"+r.hash;a.target="_blank";a.rel="noreferrer";
    a.textContent=fixed(r.time)+" ↗";a.setAttribute("aria-label",labels[i]+" receipt at "+fixed(r.time)+" UTC");
    const link=row.insertCell(); link.dataset.label=columns[5];link.append(a);
  });
  get("pool-rows").replaceChildren(table);
  get("pool-reason").textContent="The price expired at "+fixed(expiry)+" UTC. Blend refused the same 35,000 draw without adding debt shares. Repayment still worked. A manual price update restored borrowing "+recovery+"s after refusal. Debt includes accrued interest.";
  message.textContent="Replayed recorded results · Verify all 14 transactions against Stellar.";
  button.disabled=false;
  button.onclick=async()=>{
    button.disabled=true;
    message.textContent="Reading Stellar testnet…";
    try{
      const done=await verifyPool(run,n=>message.textContent="Checking Stellar · "+n+" / 14");
      message.textContent=done+" transactions verified · Blend events, transfers, share count source and two QQQ price posts.";
    }catch{
      message.textContent="Live verification incomplete. Check network access and testnet history, or verify the archive locally.";
    }finally{button.disabled=false}
  };
}

button.disabled=true;
message.textContent="Checking recorded pool decisions…";
fetch("/qqq-pool.json",{signal:AbortSignal.timeout(15000)})
  .then(r=>{if(!r.ok)throw Error();return r.json()})
  .then(render)
  .catch(()=>{message.textContent="Cannot validate the QQQ pool receipts. No decisions shown.";});
