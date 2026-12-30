import {readFile} from "node:fs/promises";
import { authentic } from "./src/verify-report.ts";
const [file,ticker]=process.argv.slice(2);
if(!file)throw Error("Usage: node verify-report.mjs report.json [QQQ]");
const r=JSON.parse(await readFile(file,"utf8"));
if(!(await authentic(r)) || (ticker && r.symbol!==ticker))throw Error("Invalid signature or symbol");
console.log("Ed25519 signature valid ·",r.keyId);
if(r.symbol) {
 const now=Math.floor(Date.now()/1000);
 const usable=r.state==="estimate" && r.network==="testnet" && r.advisoryOnly===true && r.poolCalled===false &&
   r.issuedAt<=now+5 && r.observed<=now+5 && now<r.expiresAt && r.expiresAt<=r.observed+60 && now<r.priceAt+300;
 console.log(r.symbol,usable?"Current example estimate only":"Unavailable for a current estimate",r.reason);
 if(!usable)process.exitCode=2;
} else console.log("Signed pilot snapshot",r.status,r.issuedAt);
