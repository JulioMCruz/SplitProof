import {canonical} from "./report-codec.ts";
import {units,validStudy,type Study} from "./exit-model.ts";

// Fixed pair, issuers and size policy. The signature cannot be reused as a production feed.
export const domain="splitproof.cc/testnet/SPY-USDC/50/v1\n";
export async function tick(report:Study) {
  if(!validStudy(report,"SPY")||report.reason||!report.ref||!report.count)throw Error("Held reference");
  const sale=report.sales[1];
  if(sale.usd!==50||sale.state!=="route"||!sale.out||units(sale.out)<=0n)throw Error("No $50 route");
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(report))));
  const fields=[BigInt(report.started),BigInt(report.ref.at),units(report.ref.share),units(report.ref.bid),
    BigInt(report.count.now),units(sale.units),units(sale.out)];
  if(fields.some(x=>x<=0n||x>=1n<<127n))throw Error("Invalid tick");
  const prefix=new TextEncoder().encode(domain);
  const bytes=new Uint8Array(prefix.length+fields.length*16+32);
  bytes.set(prefix);
  const view=new DataView(bytes.buffer);
  fields.forEach((x,i)=>{
    view.setBigUint64(prefix.length+i*16,x>>64n);
    view.setBigUint64(prefix.length+i*16+8,x);
  });
  bytes.set(hash,bytes.length-32);
  return {bytes,hash,fields};
}
