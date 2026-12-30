import saved from "./mainnet-case.json" with {type:"json"};
import run from "./recovery-run.json" with {type:"json"};
import {verifyCase} from "./mainnet-case.ts";
import {validateRun,verifyRecovery} from "./recovery-check.ts";
import {recoveryImpact} from "./recovery-impact.ts";

const seconds=validateRun(run);
const first=saved.market.swaps[0];
console.log(JSON.stringify({split:saved.split.hash,swap:first.hash,timeAfterSplit:first.time-saved.split.effective,
  executionUSDG:first.priceMicros/1e6,entries:run.tokens.length,seconds,
  recoveryScenario:recoveryImpact(seconds),outage:recoveryImpact(seconds,false).after},null,2));
if(process.argv.includes("--live")){
  const live=await verifyCase(saved);
  console.log("Public mainnet evidence matched. Blend verified at Stellar ledger",live.ledger);
  console.log(await verifyRecovery(run),"recovery transactions matched on Stellar testnet.");
}
