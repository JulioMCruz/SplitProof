// USD figures are sensitivity calculations. The live mainnet fee sample is separate
// from whole transaction fees measured on testnet to avoid double-counting inclusion.
export function spending(ticks:number,unitStroops:number,fees:number[],xlmUSDC:number,setupUSDC:number,p95:number) {
 if(![ticks,unitStroops,p95,...fees].every(x=>Number.isSafeInteger(x)&&x>0)||fees.length!==2||
    ![xlmUSDC,setupUSDC].every(x=>Number.isFinite(x)&&x>0))throw Error("Incomplete pricing");
 const data=ticks*unitStroops/1e7;
 const payment=ticks*fees[0]*xlmUSDC/1e7,publication=ticks*fees[1]*xlmUSDC/1e7;
 const subtotal=setupUSDC+data+payment+publication;
 return {ticks,data,payment,publication,subtotal,room:50-subtotal,
   mainnetInclusionOnly:2*ticks*p95*xlmUSDC/1e7,ready:false};
}
