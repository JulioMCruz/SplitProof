// Validate and aggregate public Morpho data. Keep addresses in memory only.
type Row = {chain_id:number;market_id:string;borrower_address:string;borrow_shares:string};
type Page = {cursor:string|null; last_indexed_block:string; data:Row[]};
export const root="https://api.morpho.org/v0/blue/markets/";
export function summarizePositions(page:Page,marketId:string,unique?:Set<string>,all?:Set<string>){
  if (!/^0x[0-9a-f]{64}$/.test(marketId) || page.cursor!==null ||
      !/^[1-9]\d*$/.test(page.last_indexed_block) || !Array.isArray(page.data)) throw Error("Incomplete market page");
  const ids=new Set<string>();
  let largest=0n,total=0n;
  for(const p of page.data){
    const key=p.borrower_address.toLowerCase();
    if(p.chain_id!==4663 || p.market_id!==marketId || !/^0x[0-9a-f]{40}$/.test(key) ||
      ids.has(key) || !/^[1-9]\d*$/.test(p.borrow_shares)) throw Error("Invalid position");
    ids.add(key);
    const amount=BigInt(p.borrow_shares);
    total+=amount;
    if(amount>largest)largest=amount;
  }
  for(const key of ids){unique?.add(key);all?.add(key)}
  return {marketId,block:page.last_indexed_block,positions:ids.size,
    topShareBps:total?Number(largest*10000n/total):null};
}
export async function readPositions(marketId:string,origin:string){
  if(!/^0x[0-9a-f]{64}$/.test(marketId))throw Error("Bad market");
  const url=root+"4663:"+marketId;
  const read=async(path:string)=>{
    const r=await fetch(url+path,{signal:AbortSignal.timeout(12000),cache:"no-store",redirect:"error",credentials:"omit"});
    if(!r.ok)throw Error("Market data unavailable");
    return r.json();
  };
  const [meta,page]=await Promise.all([read(""),read("/borrow-positions?limit=1000")]);
  if(meta.data.market_id!==marketId || meta.data.chain_id!==4663 ||
    meta.data.collateral_token.toLowerCase()!==origin.toLowerCase())throw Error("Collateral mismatch");
  return summarizePositions(page,marketId);
}
