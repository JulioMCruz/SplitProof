import {listing} from "./listing.ts";
import {replayDebt} from "./debt-window.ts";
import {replayPool,verifyPool,type PoolRun} from "./qqq-receipts.ts";

const get=(id:string)=>document.getElementById(id)!;
const button=get("pool-check") as HTMLButtonElement;
const message=get("pool-message");
const base="https://stellar.expert/explorer/testnet/";
const usd=new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fixed=(time:number)=>new Date(time*1000).toISOString().slice(11,19);
const labels=["Opening balance","Above capacity","First draw","Return first draw","Price expired","Repay on hold","New price"];

let selected=0;
function render(run:PoolRun,passive:boolean,version:number){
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
  get("pool-reason").textContent="The price expired at "+fixed(expiry)+" UTC. Blend refused the same 35,000 draw without adding debt shares. Repayment still worked. "+(passive?
    "The borrower waited for a separate feed post. The next draw succeeded "+recovery+"s after refusal.":
    "A manual price update restored borrowing "+recovery+"s after refusal.")+" Debt includes accrued interest.";
  for(const id of ["pool-contract","pool-oracle"])get(id).hidden=false;
  message.textContent="Replayed recorded results · Verify all 14 transactions against Stellar.";
  button.disabled=false;
  button.onclick=async()=>{
    button.disabled=true;
    message.textContent="Reading Stellar testnet…";
    try{
      const done=await verifyPool(run,n=>{if(version===selected)message.textContent="Checking Stellar · "+n+" / 14"});
      if(version!==selected)return;
      message.textContent=done+" transactions verified · Blend events, transfers, share count source and two QQQ price posts.";
    }catch{
      if(version!==selected)return;
      message.textContent="Live verification incomplete. Check network access and testnet history, or verify the archive locally.";
    }finally{if(version===selected)button.disabled=false}
  };
}


async function selectRun(passive:boolean){
  const version=++selected;
  const path=passive?"/qqq-passive.json":"/qqq-pool.json";
  button.disabled=true;
  button.onclick=null;
  for(const option of document.querySelectorAll<HTMLButtonElement>("#runs button")){
    option.setAttribute("aria-pressed",String((option.dataset.run==="passive")===passive));
  }
  get("pool-rows").replaceChildren();
  get("pool-reason").textContent="";
  for(const id of ["pool-contract","pool-oracle"])get(id).hidden=true;
  get("pool-download").setAttribute("href",path);
  message.textContent="Checking recorded pool decisions…";
  try{
    const response=await fetch(path,{signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error();
    const run=await response.json();
    if(version!==selected)return;
    if(run.account!==(passive?"GCZY2AQKBJOXGAPX6LPOXINIJ7TVNM6HKDCEA4WD3D6QQBY3ZS63OFAZ":"GAIGGVH77XOFHEBKGBUFPUQYO4SRUOQX2H3DGBAAIGWXMXQSNAKWA6UL"))throw Error();
    render(run,passive,version);
  }catch{
    if(version===selected)message.textContent="Cannot validate the QQQ pool receipts. No decisions shown.";
  }
}
document.querySelectorAll<HTMLButtonElement>("#runs button").forEach(option=>{
  option.onclick=()=>selectRun(option.dataset.run==="passive");
});
void selectRun(false);

const replay=get("debt-replay") as HTMLButtonElement;
replay.onclick=async()=>{
  replay.disabled=true;
  const status=get("debt-result");
  status.textContent="Checking the archived market events…";
  try{
    const result=await fetch("/qqq-debt.json",{signal:AbortSignal.timeout(15000)});
    if(!result.ok)throw Error();
    const {assets,totals:t,count}=await replayDebt(new Uint8Array(await result.arrayBuffer()));
    status.textContent=count+" archived events matched · "+t.Borrow+" draws, "+t.Repay+" repayments, "+
      t.Liquidate+" liquidation and "+t.AccrueInterest+" interest updates. Stored debt was "+
      usd.format(Number(assets)/1e6)+" USDG. The CLI also checks the public chain.";
  }catch{status.textContent="Archive check failed. Recompute from mainnet before using this figure."}
  finally{replay.disabled=false}
};

const checkListing=get("listing-check") as HTMLButtonElement;
checkListing.onclick=async()=>{
  const result=get("listing-result");
  result.textContent="Checking the pool and its oracle on Stellar…";
  checkListing.disabled=true;
  try{
    const live=await listing().catch(()=>listing("https://soroban-rpc.mainnet.stellar.gateway.fm"));
    const token=live.prices.find(p=>p.id===live.qqq)!;
    const reserves=live.prices.filter(p=>p.listed);
    const symbols=reserves.map(p=>p.symbol).join(", ");
    const quote=token.price?"quote returned":token.error?"error #"+token.error:"no quote";
    result.textContent="Live · Reserve ledger "+live.ledger+" · "+symbols+" · "+
      reserves.filter(p=>p.price).length+"/"+reserves.length+" quotes returned. QQQ holding "+
      (live.allowed.value?"allowed":"restricted")+" · "+(token.listed?"listed":"unlisted")+" · "+quote+
      " at ledger "+token.ledger+". Quote presence alone does not establish freshness.";
  }catch{
    result.textContent="Live check incomplete. The dated snapshot above remains available.";
  }finally{checkListing.disabled=false}
};
