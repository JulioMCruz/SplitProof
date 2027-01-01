// One non-exportable-in-protocol, in-memory key per job. The only output is public.
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
  Address,
} from "@stellar/stellar-sdk";
import { codeOf, server, READER, read, patiently } from "./src/stage.ts";
import { replayJoint } from "./src/joint-receipts.ts";
import { jointTick } from "./src/joint-tick.ts";
import deployment from "../deployments/testnet.json" with { type: "json" };
import run from "./public/pool-joint.json" with { type: "json" };
const { STAGE, STATION } = process.env;
assert(/^C[A-Z2-7]{55}$/.test(STAGE));
assert(["north", "south"].includes(STATION));
const digest = createHash("sha256").update(readFileSync("public/wasm/committed.wasm")).digest("hex");
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const renewed = createHash("sha256").update(readFileSync("public/wasm/renewal.wasm")).digest("hex");
const rescue = createHash("sha256").update(readFileSync("public/wasm/rescue.wasm")).digest("hex");
const ticket = createHash("sha256").update(readFileSync("public/wasm/underwrite.wasm")).digest("hex");
const deployed = await codeOf(STAGE);
assert(deployed === digest || deployed === renewed || deployed === rescue || deployed === ticket);
await replayJoint(run);
const { extra } = await jointTick(run.rounds[1].report);
const tx = new TransactionBuilder(new Account(READER, "0"), {
  fee: "100",
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(new Contract(STAGE).call("terms"))
  .setTimeout(30)
  .build();
const r = await patiently(async () => {
  const v = await server.simulateTransaction(tx);
  assert(rpc.Api.isSimulationSuccess(v) && v.result);
  return v;
});
const raw = r.result.retval;
const a = scValToNative(raw);
assert(a.stage === STAGE && a.protected === true && a.expires > r.latestLedger + (deployed === digest ? 450 : 10));
assert.equal(new Set(Object.values(a.people)).size, 4);
assert(a.quantity === extra[2] && a.budget === extra[3] && a.backstop === deployment.backstop);
const [pool, stock, usd, balance] = await Promise.all([
  codeOf(a.pool),
  codeOf(a.stock),
  codeOf(a.usd),
  patiently(() => read(a.usd, "balance", [new Address(STAGE).toScVal()])),
]);
assert(
  pool === deployment.wasm.blend_pool_v2 &&
    stock === deployment.wasm.share_token &&
    usd === stock &&
    balance >= a.budget,
);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const report = {
  station: STATION,
  stage: STAGE,
  terms: raw.toXDR("base64"),
  ledger: r.latestLedger,
  runId: process.env.GITHUB_RUN_ID || "local",
  host: createHash("sha256").update(readFileSync("/proc/sys/kernel/random/boot_id")).digest("hex"),
  key: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
  sig: sign(null, raw.toXDR(), privateKey).toString("base64"),
};
console.log("BID_VOTE=" + Buffer.from(JSON.stringify(report)).toString("base64"));
