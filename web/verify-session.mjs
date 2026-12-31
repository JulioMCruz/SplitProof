import {readFile} from "node:fs/promises";
import {verifyDay,firstDay,sessionSummary} from "./src/session.ts";

const path = process.argv.slice(2).find(arg=>arg!=="--require-close"&&arg!=="--require-hour");
const raw = path ? await readFile(path, "utf8") :
  await fetch("https://splitproof.cc/api/pilot?day="+firstDay, {signal:AbortSignal.timeout(30000)})
    .then(response => { if(!response.ok) throw Error("Pilot unavailable"); return response.text() });
const report = JSON.parse(raw);
const result = await verifyDay(report);
console.log(JSON.stringify({signature:"verified", ...result},null,2));
if(process.argv.includes("--require-close") && !result.archived) throw Error("No signed close yet");
if(process.argv.includes("--require-hour")){
  sessionSummary(result,report.issuedAt,Math.floor(Date.now()/1000));
  if(result.consecutive<60)throw Error("Fewer than 60 consecutive completed minutes recorded");
}
