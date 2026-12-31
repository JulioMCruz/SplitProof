import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { checkJobs } from "./check-jobs.mjs";
import { replayRenewal, verifyRenewal, renewalHash } from "./src/renewal-proof.ts";
const run = JSON.parse(
  await readFile(process.argv.find((x) => x.endsWith(".json")) ?? "public/renewal.json", "utf8"),
);
assert.equal(
  createHash("sha256")
    .update(await readFile("public/wasm/renewal.wasm"))
    .digest("hex"),
  renewalHash,
);
const { runs, terms, seconds, count, repayments } = replayRenewal(run);
console.log(
  "Renewed through",
  terms.expires,
  "refund after expiry check (s)",
  seconds,
  "repayments (units)",
  repayments,
);
if (!process.argv.includes("--offline")) {
  assert.equal(await verifyRenewal(run), count);
  console.log(count, "transactions confirmed by Horizon and contract code checked");
}
if (process.argv.includes("--jobs"))
  runs.forEach((id, i) => checkJobs(id, run.workflow, terms.stage, i ? run.newVotes : run.votes));
