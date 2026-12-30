import {readFile} from "node:fs/promises";
import {verifyDay,firstDay} from "./src/session.ts";

const path = process.argv.slice(2).find(arg=>arg!=="--require-close");
const raw = path ? await readFile(path, "utf8") :
  await fetch("https://splitproof.cc/api/pilot?day="+firstDay, {signal:AbortSignal.timeout(30000)})
    .then(response => { if(!response.ok) throw Error("Pilot unavailable"); return response.text() });
const result = await verifyDay(JSON.parse(raw));
console.log(JSON.stringify({signature:"verified", ...result},null,2));
if(process.argv.includes("--require-close") && !result.archived) throw Error("No signed close yet");
