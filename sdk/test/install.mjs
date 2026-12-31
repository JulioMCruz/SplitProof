// Exercise only the published surface, from a new project outside this repository.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import pkg from "../package.json" with {type:"json"};
const path = fileURLToPath(new URL("../../web/dist/sdk/v" + pkg.version + "/", import.meta.url));
const file = "splitproof-sdk-" + pkg.version + ".tgz";
const digest = createHash("sha256").update(readFileSync(path+file)).digest("hex");
assert.equal(readFileSync(path+"SHA256SUMS","utf8").trim(),digest+"  "+file);
const cwd = mkdtempSync(join(tmpdir(),"splitproof-consumer-"));
writeFileSync(join(cwd,"package.json"), JSON.stringify({private:true,type:"module"}));
execFileSync("npm",["install","--offline","--no-audit","--no-fund","--ignore-scripts",path+file],{cwd});
copyFileSync(path+"examples/curator.mjs",join(cwd,"curator.mjs"));
const log = execFileSync(process.execPath,["curator.mjs"],{cwd,encoding:"utf8"});
assert.ok(/REJECT[^]*PASS[^]*REJECT/.test(log));
writeFileSync(join(cwd,"stress.mjs"), `
  import { SplitProof } from "@splitproof/sdk";
  import later from "@splitproof/sdk/later" with { type:"json" };
  const q = {asset:"SPY",collateralUSD:50,requestedLoan:4,slippageBps:600,delaySeconds:0};
  const result = await SplitProof.replayLiquidation(q,later);
  const pair=await SplitProof.replayExits({...q,loanA:4,loanB:4,slippageBps:500},(await import("@splitproof/sdk/sample",{with:{type:"json"}})).default);
  if(pair.reason!=="SHARED_LIMIT")throw Error("Pair replay");
  if(result.decision!=="REJECT"||result.maximumCredit!=="3.9900007")throw Error("Adverse replay");
`);
execFileSync(process.execPath,["stress.mjs"],{cwd});
writeFileSync(join(cwd,"check.ts"), `
  import { SplitProof, type Assessment, type Request } from "@splitproof/sdk";
  const q: Request = { asset: "SPY", collateralUSD: 50, requestedLoan: "4.0000000" };
  const decision: Assessment = await SplitProof.evaluate(q);
  await SplitProof.liquidate({...q,slippageBps:600,delaySeconds:0});
  console.log(decision.report?.sales, decision.reason);
`);
const tsc = resolve(process.argv[2] || "node_modules/typescript/bin/tsc");
execFileSync(process.execPath,[tsc,"--strict","--noEmit","--module","nodenext","--target","es2023","check.ts"],{cwd,stdio:"inherit"});
console.log("Verified SHA-256, offline npm install, standalone replay and TypeScript imports.");
