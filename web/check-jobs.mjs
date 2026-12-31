import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
export function checkJobs(runId, workflowSha, stage, votes) {
  const view = (...args) =>
    execFileSync("gh", ["run", "view", runId, "-R", "JulioMCruz/SplitProof", ...args], {
      encoding: "utf8",
      timeout: 35000,
      maxBuffer: 4 * 1024 * 1024,
    });
  const workflow = JSON.parse(view("--json", "headSha,jobs,conclusion,displayTitle"));
  assert.equal(workflow.headSha, workflowSha);
  assert.equal(workflow.conclusion, "success");
  assert.equal(workflow.displayTitle, "Witness " + stage);
  for (const vote of votes) {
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
