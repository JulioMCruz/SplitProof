// Verify a new public observation with a direct RPC read. No signing key or wallet.
import { SplitProof, depthTest } from "@splitproof/sdk";
import * as stellar from "@stellar/stellar-sdk";
import { checkDirect } from "./source.mjs";
import { writeFileSync } from "node:fs";

const intent={...SplitProof.exampleIntent(1),mode:"live",amount:"100",reference:crypto.randomUUID().replaceAll("-","")};
const {file}=await SplitProof.fetchProposal(intent);
const {observed,...report}=await checkDirect(stellar,file);
const {scenario}=depthTest(file.proposal.book,intent.account,"100",4500);
console.log(JSON.stringify({report,simulatedJointCutBps:4500,proposed:scenario.proposed},null,2));
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({file,observed},null,2)+"\n",{flag:"wx"});
