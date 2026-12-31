// Run as a separate, short-lived process. No key crosses the IPC boundary.
import {createPrivateKey,createPublicKey,generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {createInterface} from "node:readline";
import assert from "node:assert/strict";
import {Address} from "@stellar/stellar-sdk";
import {reference} from "./src/scan.ts";
import {fromRobinhoodChain} from "./src/stocks.ts";
import {catalog,clock,units,bestRoute,routeQuery,hold} from "./src/exit-model.ts";
import {jointTick} from "./src/joint-tick.ts";
import {tick} from "./src/credit-tick.ts";
import {authentic} from "./src/verify-report.ts";

const standalone=!process.send;
const privateKey=standalone?createPrivateKey(readFileSync(process.argv[2])):generateKeyPairSync('ed25519').privateKey;
assert.equal(privateKey.asymmetricKeyType,"ed25519");
const pub=createPublicKey(privateKey).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
const stock=catalog.find(s=>s.symbol==="SPY");
const near=(x,y)=>x>0n&&y>0n&&(x>y?x-y:y-x)*10000n<=y*25n;

async function witness({report,stage,joint=false}){
 assert(await authentic(report),"Publisher signature");
 assert(/^C[A-Z2-7]{55}$/.test(stage));
 if(standalone)assert.equal(process.argv[3],stage,"Pin the stage address");
 const pair=joint?await jointTick(report):null;
 const {bytes,fields}=pair??await tick(report);
 // A publisher clock slightly ahead of this host is still a future quote.
 // Wait for actual local time, then re-read the market and check freshness.
 const wait=report.started*1000-Date.now();
 assert(wait<=5000);
 if(wait>0)await sleep(wait+20);
 const sale=report.sales[1];
 // Re-read the same amount, both issuers, live price and chain multiplier. No coordinator URLs.
 const [res,ref,[count],double]=await Promise.all([
   fetch(routeQuery("SPY",sale.units),{redirect:"error",signal:AbortSignal.timeout(8500)}),
   reference(stock),fromRobinhoodChain([stock]),
   pair?fetch(routeQuery("SPY",pair.both.units),{redirect:"error",signal:AbortSignal.timeout(8500)}):null]);
 if(pair){
   assert(double?.ok);
   const two=bestRoute((await double.json())._embedded.records,"SPY",pair.both.units);
   assert(two.state==="route"&&near(units(two.out),pair.extra[3]));
 }
 assert(res.ok);
 const route=bestRoute((await res.json())._embedded.records,"SPY",sale.units);
 const now=clock();
 assert(!hold(ref,{now:String(count.now),next:String(count.next),effective:count.effectiveAt},now));
 assert(now>=report.started && now-report.started<45 && now-report.ref.at<300);
 assert.equal(count.now,fields[4]);
 assert(near(units(ref.bid),fields[3])&&near(units(ref.share),fields[2]));
 assert(route.state==="route"&&near(units(route.out),fields[6]));
 const msg=Buffer.concat([pair?.msg??bytes,new Address(stage).toScVal().toXDR()]);
 return {pub,sig:sign(null,msg,privateKey).toString("base64")};
}
if(standalone){
 for await(const line of createInterface({input:process.stdin}))console.log(JSON.stringify(await witness(JSON.parse(line))));
}else{
 process.on("message",async task=>{
    try{process.send(await witness(task))}catch{process.send({error:"Witness withheld signature"})}
 });
 process.send({pub});
}
