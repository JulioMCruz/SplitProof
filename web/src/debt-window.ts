// Stored debt in Morpho Blue. Omit account identifiers, retain only market deltas.
export type Delta={block:number; index:number; tx:string; kind:string; args:string[]};
export function debtAt(rows:Delta[],block:number){
  let assets=0n, shares=0n, previous=-1, index=-1, count=0;
  const totals={Borrow:0,Repay:0,Liquidate:0,AccrueInterest:0};
  if(!Number.isSafeInteger(block)||block<0)throw Error("Invalid cutoff");
  for(const r of rows){
    if(!Number.isSafeInteger(r.block)||!Number.isSafeInteger(r.index)||r.index<0||r.block<0||
      r.block<previous||(r.block===previous&&r.index<=index)||!/^0x[0-9a-f]{64}$/.test(r.tx)||
      !r.args.every(n=>/^(0|[1-9][0-9]*)$/.test(n))||r.args.length!==(r.kind==="Liquidate"?5:r.kind==="AccrueInterest"?3:2))
      throw Error("Invalid or unordered debt event");
    previous=r.block;index=r.index;
    if(r.block>block) continue;
    const [a,b,,d,e]=r.args.map(BigInt);
    switch(r.kind){
      case "Borrow": assets+=a;shares+=b;totals.Borrow++;break;
      case "Repay": assets=assets>a?assets-a:0n;shares-=b;totals.Repay++;break;
      case "Liquidate": assets=(assets>a?assets-a:0n)-d;shares-=b+e;totals.Liquidate++;break;
      case "AccrueInterest": assets+=b;totals.AccrueInterest++;break;
      default: throw Error("Unknown debt event");
    }
    if(assets<0n||shares<0n) throw Error("Inconsistent debt");
    count++;
  }
  return {block,count,totals,assets:String(assets),shares:String(shares)};
}

export const debtDigest="0e9f6c5df7f226dfc4f708a4b4b11f6ce1f163aaa391eeae9f9649c5861d8e31";
export async function replayDebt(bytes:Uint8Array<ArrayBuffer>){
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("")!==debtDigest)
    throw Error("Debt archive changed");
  const {events,change}=JSON.parse(new TextDecoder().decode(bytes));
  const debt=debtAt(events,143745261);
  if(debt.count!==607||debt.assets!=="292289186766"||debt.shares!=="291480930685201730")throw Error("Debt reconciliation failed");
  const before=BigInt(change.before),after=BigInt(change.after);
  return {...debt,change,gapBps:Number((after-before)*1000000n/after)/100};
}
