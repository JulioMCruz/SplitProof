import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { replayBids, verifyBids, marketWasm } from "./src/committed-proof.ts";
import { bid, quantity } from "./src/settlement.ts";
import { jointTick } from "./src/joint-tick.ts";
import { replayJoint } from "./src/joint-receipts.ts";
import joint from "./public/pool-joint.json" with { type: "json" };
import { decimal } from "./src/exit-model.ts";
const file = process.argv.find((a) => a.endsWith(".json")) ?? "public/commitments.json";
const run = JSON.parse(await readFile(file, "utf8"));
assert.equal(
  createHash("sha256")
    .update(await readFile("public/wasm/committed.wasm"))
    .digest("hex"),
  marketWasm,
);
await replayJoint(joint);
const { extra } = await jointTick(joint.rounds[1].report);
assert(extra[2] === quantity && extra[3] === bid);
const { control, guarded, runId } = replayBids(run);
console.log("Verified both signatures, funded order and signed market reference.");
for (const study of [control, guarded]) {
  console.log(study.pool, "backstop", decimal(study.backstop), "maker refund", decimal(study.refund));
  console.table(
    study.loans.map(({ user, paid, repaid, sold, proceeds, seconds }) => ({
      account: user.slice(0, 6),
      loan: decimal(paid),
      repaid: decimal(repaid),
      sold: decimal(sold),
      proceeds: decimal(proceeds),
      seconds,
    })),
  );
}
if (!process.argv.includes("--offline")) {
  const count = await verifyBids(run);
  assert.equal(count, run.steps.length);
  console.log(count, "transactions confirmed by Horizon with on-chain deployment checks");
}
if (process.argv.includes("--jobs")) {
  const view = (...args) =>
    execFileSync("gh", ["run", "view", runId, "-R", "JulioMCruz/SplitProof", ...args], {
      encoding: "utf8",
      timeout: 35000,
      maxBuffer: 4 * 1024 * 1024,
    });
  const workflow = JSON.parse(view("--json", "headSha,jobs,conclusion,displayTitle"));
  assert.equal(workflow.headSha, run.workflow);
  assert.equal(workflow.conclusion, "success");
  assert.equal(workflow.displayTitle, "Witness " + guarded.stage);
  for (const vote of run.votes) {
    const job = workflow.jobs.find((j) => j.name === "Observe " + vote.station);
    assert.equal(job.conclusion, "success");
    const matches = [
      ...view("--job", String(job.databaseId), "--log").matchAll(/BID_VOTE=([A-Za-z0-9+/=]{120,})/g),
    ];
    assert.equal(matches.length, 1);
    assert.deepEqual(JSON.parse(Buffer.from(matches[0][1], "base64")), vote);
    console.log("Matched public job", job.url);
  }
}
