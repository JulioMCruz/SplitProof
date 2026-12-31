import type {Liquidation} from "../../sdk/src/index.ts";
import {decimal,units,scale} from "./exit-model.ts";

const ceil = (a:bigint,b:bigint)=>(a+b-1n)/b;

// Invert the SDK's separate seven-decimal floors, in reverse order.
// This is a threshold to recheck, never an executable price.
export function requiredExit(r:Liquidation){
  if(r.decision==="HOLD"||!r.verified||r.quotedUSDC===null)return null;
  const {feeUSD,depegBps,slippageBps}=r.scenario;
  const total=units(r.totalDebt);
  if(total>BigInt(r.collateralUSD)*scale*7n/10n)return "ltv";
  if(depegBps===10000||slippageBps===10000)return "zero";
  const gross=ceil(total*10n,9n)+units(feeUSD);
  const afterSlip=ceil(gross*10000n,BigInt(10000-depegBps));
  const quote=ceil(afterSlip*10000n,BigInt(10000-slippageBps));
  const difference=quote-units(r.quotedUSDC);
  return {minimum:decimal(quote),additional:decimal(difference>0n?difference:0n)};
}
