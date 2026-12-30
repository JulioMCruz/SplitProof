// Public inputs only. Emit one anonymous position per asset. Never persist wallet addresses.
import sample from "./src/market-snapshot.json" with {type:"json"};
import { root,summarizePositions } from "./src/positions.ts";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
async function json(url,args={}){
  const r=await fetch(url,{...args,signal:AbortSignal.timeout(12000),redirect:"error"});
  if(!r.ok)throw Error("Public read failed "+r.status);
  return r.json();
}
async function rpc(method,params){
  const r=await json("https://rpc.mainnet.chain.robinhood.com",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({id:1,jsonrpc:"2.0",method,params})});
  if(!r.result)throw Error("Block not available");
  return r.result;
}
async function capture(asset){
  const {marketId}=asset.loans.slice().sort((a,b)=>b.usd-a.usd)[0];
  const url=root+"4663:"+marketId;
  const [{data:meta},{data:state},page]=await Promise.all([json(url),json(url+"/state"),json(url+"/borrow-positions?limit=1000")]);
  const check=summarizePositions(page,marketId);
  assert.equal(state.last_indexed_block,check.block);
  for(const v of [state,meta]){
    assert.equal(v.chain_id,4663);
    assert.equal(v.market_id,marketId);
  }
  assert.equal(meta.collateral_token.toLowerCase(),asset.origin.toLowerCase());
  const rows=page.data;
  assert.equal(rows.reduce((s,r)=>s+BigInt(r.borrow_shares),0n),BigInt(state.total_borrow_shares));
  const pick=rows.reduce((a,b)=>BigInt(a.borrow_shares)>=BigInt(b.borrow_shares)?a:b);
  const block="0x"+BigInt(check.block).toString(16);
  const call=(to,data)=>rpc("eth_call",[{to,data},block]);
  const [collateralDecimals,loanDecimals,code,price,multiplier,header]=await Promise.all([
    call(meta.collateral_token,"0x313ce567"),call(meta.loan_token,"0x313ce567"),call(meta.loan_token,"0x95d89b41"),
    call(meta.oracle_address,"0xa035b1fe"),call(meta.collateral_token,"0xa60bf13d"),rpc("eth_getBlockByNumber",[block,false])]);
  assert.equal(Number(collateralDecimals),18);
  assert.equal(Number(loanDecimals),6);
  assert.equal(Buffer.from(code.slice(130),"hex").toString().replaceAll("\0",""),"USDG");
  assert.equal(BigInt(header.number),BigInt(check.block));
  assert(BigInt(price)>0n && BigInt(multiplier)>0n && BigInt(pick.collateral_assets)>0n);
  const denominator=BigInt(state.total_borrow_shares)+1000000n;
  const numerator=BigInt(pick.borrow_shares)*(BigInt(state.total_borrow_assets)+1n);
  const debt=(numerator+denominator-1n)/denominator;
  assert(BigInt(pick.borrow_assets)===debt || BigInt(pick.borrow_assets)===numerator/denominator);
  if (process.argv.includes("--qqq-book")) {
    const balances=rows.map(row=>{
      const raw=BigInt(row.borrow_shares)*(BigInt(state.total_borrow_assets)+1n);
      assert(BigInt(row.borrow_assets)===raw/denominator || BigInt(row.borrow_assets)===(raw+denominator-1n)/denominator);
      assert(BigInt(row.collateral_assets)>0n && BigInt(row.borrow_shares)>0n);
      return {collateralUnits:row.collateral_assets,borrowShares:row.borrow_shares};
    }).sort((a,b)=>BigInt(a.borrowShares)>BigInt(b.borrowShares)?-1:BigInt(a.borrowShares)<BigInt(b.borrowShares)?1:0);
    return {chain:4663,symbol:asset.symbol,marketId,block:check.block,blockHash:header.hash,
      at:new Date(Number(header.timestamp)*1000).toISOString(),marketUrl:url,collateral:meta.collateral_token,
      loan:meta.loan_token,oracle:meta.oracle_address,oraclePrice:String(BigInt(price)),sharesPerToken:String(BigInt(multiplier)),
      totalBorrowShares:state.total_borrow_shares,totalBorrowAssets:state.total_borrow_assets,balances};
  }
  return {...check,symbol:asset.symbol,chainId:4663,blockHash:header.hash,at:new Date(Number(header.timestamp)*1000).toISOString(),
    marketUrl:url,collateral:meta.collateral_token,loan:meta.loan_token,oracle:meta.oracle_address,
    oraclePrice:BigInt(price).toString(),sharesPerToken:BigInt(multiplier).toString(),lltvWad:meta.lltv_wad,
    collateralUnits:pick.collateral_assets,borrowShares:pick.borrow_shares,borrowAssets:pick.borrow_assets,
    totalBorrowShares:state.total_borrow_shares,totalBorrowAssets:state.total_borrow_assets,debtUnits:String(debt)};
}
const output=[];
for(const symbol of process.argv.includes("--qqq-book")?["QQQ"]:["QQQ","NVDA","SPY"]){
  for(let attempt=1;;attempt++){
    try{output.push(await capture(sample.rows.find(r=>r.symbol===symbol)));break}
    catch(error){if(attempt>=7)throw error;await wait(1200)}
  }
}
console.log(JSON.stringify(process.argv.includes("--qqq-book")?output[0]:output,null,2));
