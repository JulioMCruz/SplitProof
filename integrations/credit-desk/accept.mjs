// A desk owns both the expected order and the trusted key, independently of
// the incoming receipt. Only live receipts trigger read-only RPC calls. No loan authority.
import { verifyAdvisory } from "@splitproof/sdk";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [receiptFile, orderFile, reviewerFile, folder, mode, ...extra] = process.argv.slice(2);
if (!folder || extra.length || !["example","live"].includes(mode))
  throw Error("Expected receipt.json order.json reviewer.spki output-directory example|live");
const parse = path => JSON.parse(readFileSync(path,"utf8"));
try {
  const order = parse(orderFile);
  if (order.intent.mode !== mode) throw Error("Unexpected mode");
  const receipt = parse(receiptFile);
  const result = await verifyAdvisory(receipt,order,readFileSync(reviewerFile,"utf8").trim());
  let source=null;
  if(mode==="live"){
    const {checkDirect}=await import("./source.mjs");
    source=await checkDirect(await import("@stellar/stellar-sdk"),receipt.file);
    const {observed, ...summary}=source;
    console.log("Stellar read",JSON.stringify(summary));
  }
  mkdirSync(folder,{recursive:true,mode:0o700});
  const dest = join(folder,result.reference+".json");
  if(mode==="live" && Date.now()>=result.expiresAt*1000) throw Error("Expired");
  writeFileSync(dest, JSON.stringify({result,source,receipt},null,2),{flag:"wx",mode:0o600});
  console.log(mode==="example"?"REPLAY ONLY":"LIVE OBSERVATION",result.action,result.amount,
    "USDC · advisory only · no pool write · recorded",result.reference);
} catch(e) {
  console.error("Rejected",e.code==="EEXIST"?"duplicate order":e.message);
  process.exitCode=1;
}
