// Explicit opt-in only. Never loaded by the web app, builds or tests.
import { sampleCases, score } from "./src/review-sample.ts";
import { writeFile } from "node:fs/promises";
const cases = sampleCases();
const features = Object.fromEntries(cases.map(c=>[c.id,c.features]));
const criteria = { flag:"Likely absolute gap above 50 bps", quiet:"Likely absolute gap at or below 50 bps" };
const instruction = "Review each historical QQQ minute independently. Estimate whether the absolute testnet vs market-close gap at that minute exceeded 50 basis points. The market proxy is five minutes old. Count and price ages are in seconds. A stale price alone need not indicate a large gap. For diagnostics only.";
const state = instruction+"\n"+JSON.stringify(features);
async function call(url,key,body) {
  const response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(90000),
    headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!response.ok) throw new Error("HTTP "+response.status);
  return response.json();
}
const providers={
  ollama:async key=>{
    const r=await call("https://ollama.com/api/chat",key,{model:"gpt-oss:20b",stream:false,think:"low",
      messages:[{role:"user",content:state+"\nReturn only one JSON object mapping q1 through q8 to flag or quiet. "+JSON.stringify(criteria)}]});
    const raw=r.message.content.trim().replace(/^```(?:json)?\s*/,"").replace(/\s*```$/,"");
    return {model:r.model,answers:JSON.parse(raw)};
  },
  typesafe:async key=>{
    const questions=Object.fromEntries(cases.map(({id})=>[id,{type:"choice",instructions:"For "+id+" only, classify the likely absolute gap.",criteria}]));
    const r=await call("https://api.typesafe.ai/v1/systemone",key,{model:"jev-latest",state,questions});
    return {model:r.model,answers:Object.fromEntries(cases.map(({id})=>[id,r.answers[id].choice]))};
  }
};
const keys={ollama:process.env.SPLITPROOF_OLLAMA_API_KEY,typesafe:process.env.SPLITPROOF_TYPESAFE_API_KEY};
if(process.argv[2]!=="--live") {
  console.log("Offline preview. No API calls. Use --live with both provider keys to run.");
  console.log(JSON.stringify(features,null,2));
} else {
  if (!keys.ollama || !keys.typesafe) throw new Error("Both keys required");
  const results={};
  for (const [name,ask] of Object.entries(providers)) {
    try {
      const {model,answers}=await ask(keys[name]);
      const totals=score(answers,cases);
      if(typeof model!=="string" || !/^[\w.:-]{1,80}$/.test(model)) throw new Error();
      results[name]={model,decisions:cases.map(c=>answers[c.id]),totals};
      console.log(name,model,totals);
    } catch (e) {
      console.error(name,/^HTTP \d{3}$/.test(e.message)?e.message:"Provider unavailable or invalid response");
      process.exitCode=1;
    }
  }
  await writeFile(process.argv[3]??"qqq-review.json",JSON.stringify({at:new Date().toISOString(),cases,results},null,2)+"\n",{flag:"wx"});
}
