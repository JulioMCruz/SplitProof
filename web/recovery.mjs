// Testnet only. Five ephemeral accounts, one operator and synthetic assets.
import deployment from "../deployments/testnet.json" with { type: "json" };
import joint from "./public/joint-depth.json" with { type: "json" };
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { Address, Networks, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { server, create, newVisitor, transact, send, patiently, codeOf } from "./src/stage.ts";
import { marketBook } from "./src/underwrite.ts";
const p = JSON.parse(await readFile("public/underwrite.json")).ticket.file.proposal;
const wasm = await readFile("public/wasm/recovery.wasm");
const digest = createHash("sha256").update(wasm).digest("hex");
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);

const pricing = joint.contract;
assert.equal(await codeOf(pricing), joint.digest);
const book = marketBook(p);
const u = (n) => nativeToScVal(n, { type: "u32" }),
  i = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const addr = (a) => new Address(a).toScVal();
const code = (k) => nativeToScVal(Buffer.from(deployment.wasm[k], "hex"));
const [B, C, lender, maker, keeper] = await Promise.all(
  Array.from({ length: 5 }, () => patiently(newVisitor)),
);
const people = { first: B.address, lender: lender.address, maker: maker.address, second: C.address };
const map = xdr.ScVal.scvMap(
  Object.entries(people).map(([k, v]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: addr(v) })),
);
await mkdir("../target", { recursive: true });
const filename = "../target/recovery-" + Date.now() + ".json";
const run = { network: "testnet", digest, pricing, people, keeper: keeper.address, arms: {}, steps: [] };
async function persist() {
  await writeFile(filename, JSON.stringify(run, null, 2) + "\n");
}
async function record(label, fn) {
  console.log("start", label);
  const { hash, value } = await patiently(fn);
  const tx = await patiently(async () => {
    const t = await server.getTransaction(hash);
    assert.equal(t.status, "SUCCESS");
    return t;
  });
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({
    returnValue: tx.returnValue,
    events: tx.events.contractEventsXdr.flat(),
  }).toXDR("base64");
  const step = {
    label,
    hash,
    time: Number(tx.createdAt),
    ledger: tx.ledger,
    preimage,
    envelope: tx.envelopeXdr.toXDR("base64"),
  };
  console.log(label, tx.ledger, hash);
  run.steps.push(step);
  await persist();
  return value;
}

const waitFor = async (goal) => {
  for (;;) {
    const { sequence } = await patiently(() => server.getLatestLedger());
    if (sequence >= goal) return;
    console.log(sequence, goal - sequence, "ledgers to target");
    await new Promise((resolve) => setTimeout(resolve, Math.min(30000, (goal - sequence) * 3800)));
  }
};
const call = (side, label, v, fn, args = []) =>
  record(side + "-" + label, () => send(v, run.arms[side].contract, fn, args, fn !== "resolve"));
await record("upload", () => transact(lender, "upload", Operation.uploadContractWasm({ wasm }), false));
for (const side of ["auction", "vault"]) {
  const mode = nativeToScVal(side === "vault");
  const contract = await record(side + "-create", () =>
    create(
      lender,
      digest,
      [
        map,
        addr(pricing),
        code("share_token"),
        code("blend_pool_v2"),
        code("demo_feed"),
        addr(deployment.backstop),
      ],
      randomBytes(32),
    ),
  );
  assert.equal(await codeOf(contract), digest);
  const arm = (run.arms[side] = { contract });
  arm.desk = await call(side, "seed", lender, "seed");
  assert.equal(await codeOf(arm.desk.pool), deployment.wasm.blend_pool_v2);
  await call(side, "fund", maker, "fund", [u(1), i(600000000), u(4500)]);
  const b = await call(side, "B", B, "draw", [u(1), addr(B.address), i(427500000), book]);
  assert.equal(b.lot, 500000000n);
  await call(side, "repay", B, "close", [u(1), addr(B.address), nativeToScVal(false)]);
  await call(side, "terms", maker, "offer_c", [mode]);
  const due = (await patiently(() => server.getLatestLedger())).sequence + 14;
  arm.due = due;
  const t = await call(side, "C", C, "take_c", [mode, u(due), i(100000000), book]);
  assert.equal(t.due, due);
  assert.equal((await call(side, "early", keeper, "resolve")).code, 1);
  assert.equal((await call(side, "locked", maker, "release", [u(1)]))[0], false);
}
await waitFor(run.arms.auction.due);
const start = await call("auction", "start", keeper, "resolve");
assert.equal(start.code, 3);
console.log("auction block", start.block);
await waitFor(run.arms.vault.due);
const exit = await call("vault", "settle", keeper, "resolve");
console.log(exit);
assert.equal(exit.code, 0);
assert.equal((await call("vault", "again", keeper, "resolve")).code, 2);
// Explicit timing policy for the control. Wait until at least 80% of the lot
// is available, with no backstop debt. Record the actual inclusion tick.
await waitFor(start.block + 160);
const fill = await call("auction", "fill", maker, "buy");
console.log(fill);
assert.equal(fill.shares, 0n);
assert.equal((await call("auction", "again", keeper, "resolve")).code, 2);
console.log(filename, run.steps.length);
