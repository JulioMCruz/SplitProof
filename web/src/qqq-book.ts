import book from "./qqq-book.json" with {type:"json"};
import {replayPosition} from "./replay-position.ts";

export function stressBook(dollars:number,data=book){
  const position=replayPosition("QQQ")!.source;
  const total=BigInt(data.totalBorrowShares);
  if(!Number.isSafeInteger(dollars) || dollars<=0 || data.chain!==4663 || data.symbol!=="QQQ" ||
    data.marketId!==position.marketId || data.collateral!==position.collateral || data.loan!==position.loan ||
    data.oracle!==position.oracle || BigInt(data.oraclePrice)<=0n || total<=0n ||
    data.balances.reduce((n,x)=>n+BigInt(x.borrowShares),0n)!==total)
    throw Error("Invalid QQQ book");
  const request=BigInt(dollars)*100n;
  const rows=data.balances.map(r=>{
    const shares=BigInt(r.borrowShares), units=BigInt(r.collateralUnits);
    if(shares<=0n||units<=0n)throw Error("Invalid balance");
    const debt=(shares*(BigInt(data.totalBorrowAssets)+1n)+total+999999n)/(total+1000000n);
    const debtCents=(debt+9999n)/10000n;
    const collateral=units*BigInt(data.oraclePrice)/(10n**36n*10000n);
    const required=debtCents+request;
    const fits=collateral*70n/100n>=required;
    const staleFits=collateral*8n*70n/100n>=required;
    return {debtCents:String(debtCents),fits,staleFits,flipped:!fits&&staleFits};
  });
  return {at:data.at,block:data.block,url:data.marketUrl,positions:rows.length,
    debtUsd:Number(BigInt(data.totalBorrowAssets))/1e6, fits:rows.filter(r=>r.fits).length,
    staleFits:rows.filter(r=>r.staleFits).length,flipped:rows.filter(r=>r.flipped).length,rows};
}
