// Testnet-only. Both principals use the same replay fixture. No user keys required.
import { firstBid } from "./src/fill-clock.ts";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { Address, Operation, Networks, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with { type: "json" };
import { newVisitor, send, create, transact, server, patiently, codeOf } from "./src/stage.ts";
const wasm = await readFile("../target/wasm32v1-none/release/settlement.wasm");
const digest = createHash("sha256").update(wasm).digest("hex");
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const who = (a) => new Address(a.address).toScVal();
const code = (k) => nativeToScVal(Buffer.from(deployment.wasm[k], "hex"));
const file = process.argv[2] || "../target/auction-" + Date.now() + ".json";
const run = process.argv[2]
  ? JSON.parse(await readFile(file, "utf8"))
  : { network: "testnet", digest, steps: [] };
assert.equal(run.digest, digest);
console.log(file);
async function record(label, fn) {
  const { hash, value } = await patiently(fn);
  const tx = await patiently(async () => {
    const v = await server.getTransaction(hash);
    assert.equal(v.status, "SUCCESS");
    return v;
  });
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({
    returnValue: tx.returnValue,
    events: tx.events.contractEventsXdr.flat(),
  }).toXDR("base64");
  run.steps.push({ label, hash, ledger: tx.ledger, time: Number(tx.createdAt), preimage, value });
  console.log(label, tx.ledger, hash, value);
  await writeFile(file, JSON.stringify(run, (_, v) => (typeof v === "bigint" ? String(v) : v), 2) + "\n");
  return value;
}
const done = (k) => run.steps.find((s) => s.label === k);
if (!process.argv[2]) {
  const u = await patiently(newVisitor);
  run.borrower = u.address;
  await record("upload", () => transact(u, "upload", Operation.uploadContractWasm({ wasm }), false));
  for (const arm of ["control", "protected"]) {
    const salt = randomBytes(32);
    const stage = await record(arm + "-create", () =>
      create(
        u,
        digest,
        [
          who(u),
          code("share_token"),
          code("blend_pool_v2"),
          code("demo_feed"),
          new Address(deployment.backstop).toScVal(),
          nativeToScVal(arm === "protected"),
        ],
        salt,
      ),
    );
    const state = await record(arm + "-lend", () => send(u, stage, "lend", []));
    assert.equal(await codeOf(state.pool), deployment.wasm.blend_pool_v2);
  }
  for (const arm of ["control", "protected"]) {
    await record(arm + "-shock", () => send(u, done(arm + "-create").value, "shock", []));
  }
}
const filler = await patiently(newVisitor);
// Submit once the same fixed bid covers the auction price plus a 1% buffer.
// At tick d <= 200, collateral fraction is d/200. Later the debt fraction is (400-d)/200.
for (const arm of ["protected", "control"]) {
  if (done(arm + "-settle")) continue;
  const start = done(arm + "-shock").value;
  const principal = BigInt(done(arm + "-lend").value.principal);
  const tick = firstBid(principal);
  console.log("waiting", arm, start, tick, start + tick);
  for (;;) {
    const { sequence } = await patiently(() => server.getLatestLedger());
    if (sequence >= start + tick) break;
    console.log(arm, sequence, start + tick - sequence);
    await sleep(Math.min(30000, (start + tick - sequence) * 3500));
  }
  await record(arm + "-settle", () => send(filler, done(arm + "-create").value, "settle", [who(filler)]));
}
console.log("Complete", file);
