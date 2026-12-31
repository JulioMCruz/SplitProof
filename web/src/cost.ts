// Sensitivity only. Prices are hypothetical and fees come from testnet, never a spending authorization.
type Job={path:string;schedule:string};
export function costWindow(jobs:Job[],start:string,upload:number,xlm:number,stroops:number[],price:number) {
 const schedule=(name:string)=>jobs.find(j=>j.path==="/api/"+name)?.schedule;
 const extra=schedule("prices")?.match(/^([\d,]+) 13-20 \* \* 1-5$/);
 if(schedule("refresh")!=="23 * * * *"||!extra)throw Error("Recheck cadence");
 const minutes=extra[1].split(",").map(Number);
 if(new Set(minutes).size!==minutes.length||minutes.includes(23)||minutes.some(t=>t<0||t>59))throw Error("Ambiguous cadence");
 if(![xlm,price,upload,...stroops].every(x=>Number.isFinite(x)&&x>0)||!stroops.length)throw Error("Incomplete samples");
 const begin=new Date(start+"T00:00:00Z");
 if(begin.toISOString().slice(0,10)!==start)throw Error("Invalid window");
 const days=Array.from({length:30},(_,i)=>new Date(begin.getTime()+i*86400000));
 const weekdays=days.filter(d=>d.getUTCDay()>0&&d.getUTCDay()<6).length;
 const fee=Math.max(...stroops)/1e7*upload/xlm;
 const scenarios=[["current",720+weekdays*8*minutes.length],["sessionOnly",weekdays*130]] as const;
 return {start,through:days[29].toISOString().slice(0,10),weekdays,priceAssumption:price,
    feeProxyUSDC:fee,scenarios:scenarios.map(([policy,batches])=>{
      const data=batches*price,postProxy=batches*fee;
      const subtotal=upload+data+postProxy;
      return {policy,batches,data,postProxy,subtotal,remaining:50-subtotal,maxDataPriceBeforeOtherCosts:(50-upload-postProxy)/batches};
    })};
}
