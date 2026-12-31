import {tick} from "./credit-tick.ts";
import {units,type Study} from "./exit-model.ts";

export async function jointTick(report:Study){
 const t=await tick(report);
 const single=report.sales[1], both=report.pair??report.sales[2];
 if(!both||both.state!=="route"||both.usd!==100||!both.out||
    units(both.units)!==2n*t.fields[5]||!/^\d{1,12}\.\d{7}$/.test(both.out)||units(both.out)<=0n||
    ![single.at,both.at].every(v=>Number.isSafeInteger(v)&&v>=report.started&&v<=report.completed)||
    Math.abs(single.at-both.at)>3)throw Error("Invalid joint sale");
 const extra=[BigInt(single.at),BigInt(both.at),units(both.units),units(both.out)];
 const tag=new TextEncoder().encode("splitproof.cc/testnet/SPY-USDC/joint/v1\n");
 const msg=new Uint8Array(tag.length+t.bytes.length+64);
 msg.set(tag);msg.set(t.bytes,tag.length);
 const view=new DataView(msg.buffer,msg.length-64);
 extra.forEach((v,i)=>{
   view.setBigUint64(16*i,v>>64n);
   view.setBigUint64(16*i+8,v);
 });
 return {...t,extra,msg,both};
}
