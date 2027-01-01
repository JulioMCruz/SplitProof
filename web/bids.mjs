// Testnet-only. Both principals use the same replay fixture. No user keys required.

import { readFile, writeFile } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { Address, Operation, Networks, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with { type: "json" };
import { newVisitor, send, create, transact, server, patiently, codeOf } from "./src/stage.ts";
const liquidate = process.argv.includes("--liquidate");
const rescue = process.argv.includes("--rescue");
assert(!(rescue && liquidate));
const external = process.argv.includes("--sdk");
const ticket = external || process.argv.includes("--ticket");
assert(!ticket || (!rescue && !liquidate));
const renewal = ticket || rescue || liquidate || process.argv.includes("--renew");
const wasm = await readFile(
  ticket
    ? "public/wasm/underwrite.wasm"
    : rescue
      ? "public/wasm/rescue.wasm"
      : renewal
        ? "public/wasm/renewal.wasm"
        : "public/wasm/committed.wasm",
);
const digest = createHash("sha256").update(wasm).digest("hex");
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const who = (a) => new Address(a.address).toScVal();
const code = (k) => nativeToScVal(Buffer.from(deployment.wasm[k], "hex"));
const file = "../target/bids-" + Date.now() + ".json";
const run = { network: "testnet", digest, steps: [] };
console.log(file);
async function record(label, fn, once = false) {
  const { hash, value } = once ? await fn() : await patiently(fn);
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
  console.log(label, tx.ledger, hash);
  await writeFile(file, JSON.stringify(run, (_, v) => (typeof v === "bigint" ? String(v) : v), 2) + "\n");
  return value;
}
const done = (k) => run.steps.find((s) => s.label === k);

import { execFileSync } from "node:child_process";
import { scValToNative } from "@stellar/stellar-sdk";
const repo = "JulioMCruz/SplitProof";
const cli = (...a) =>
  execFileSync("gh", a.concat(["-R", repo]), {
    encoding: "utf8",
    timeout: 35000,
    maxBuffer: 4 * 1024 * 1024,
  });
const checks = await readFile("public/wasm/SHA256SUMS", "utf8");
const name = ticket ? "underwrite" : rescue ? "rescue" : renewal ? "renewal" : "committed";
assert(
  checks
    .trim()
    .split("\n")
    .includes(digest + "  " + name + ".wasm"),
  "Unexpected archived WASM",
);
const original = server.prepareTransaction.bind(server);
server.prepareTransaction = async (tx) => {
  try {
    return await original(tx);
  } catch (e) {
    console.error(String(e).slice(0, 540));
    throw e;
  }
};
const visitor = async () => {
  const v = await patiently(newVisitor);
  await sleep(700);
  return v;
};
const user = {
  lender: await visitor(),
  first: await visitor(),
  second: await visitor(),
  maker: await visitor(),
};
const map = (values) =>
  xdr.ScVal.scvMap(
    Object.entries(values)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })),
  );
const people = map(Object.fromEntries(Object.entries(user).map(([k, v]) => [k, who(v)])));
const i = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const post = 48_969_057n;
const sides = renewal ? ["guarded"] : ["control", "guarded"];
const borrowers = ["first", "second"];
const stage = {};
const call = (side, label, signer, method, args = []) =>
  record(side + "-" + label, () => send(signer, stage[side], method, args));
const lender = user.lender;
await record("upload", () => transact(lender, "upload", Operation.uploadContractWasm({ wasm }), false));
for (const side of sides) {
  const salt = randomBytes(32);
  stage[side] = await record(side + "-create", () =>
    create(
      lender,
      digest,
      [
        people,
        code("share_token"),
        code("blend_pool_v2"),
        code("demo_feed"),
        new Address(deployment.backstop).toScVal(),
        nativeToScVal(side === "guarded"),
      ],
      salt,
    ),
  );
  console.log("Stage", side, stage[side]);
  const arm = await call(side, "seed", lender, "seed");
  assert.equal(await codeOf(arm.pool), deployment.wasm.blend_pool_v2);
  const terms = await call(side, "post", user.maker, "post", [
    i(post),
    nativeToScVal(renewal ? 36 : 1100, { type: "u32" }),
  ]);
  assert.equal(terms.budget, post);
}
const id = stage.guarded;
async function issueTicket() {
  const response = await fetch("https://splitproof.cc/api/ticket?stage=" + id, {
    signal: AbortSignal.timeout(32000),
  });
  if (!response.ok) throw Error("Ticket " + response.status + " " + (await response.text()).slice(0, 140));
  return response.json();
}
const issued = ticket
  ? patiently(issueTicket).then(
      (t) => ({ t }),
      (error) => ({ error }),
    )
  : null;
async function witnesses() {
  console.log("Dispatching witness", id);
  cli("workflow", "run", "witness.yml", "--ref", "main", "-f", "stage=" + id);
  for (let n = 0; n < 50; n++) {
    await sleep(6000);
    const job = JSON.parse(
      cli(
        "run",
        "list",
        "--workflow",
        "witness.yml",
        "--json",
        "databaseId,displayTitle,status,conclusion,headSha",
      ),
    ).find((j) => j.displayTitle === "Witness " + id && String(j.databaseId) !== run.votes?.[0].runId);
    if (!job) continue;
    console.log("witness", job.databaseId, job.status, job.conclusion);
    if (job.status !== "completed") continue;
    assert.equal(job.conclusion, "success");
    const logs = cli("run", "view", String(job.databaseId), "--log");
    const votes = [...logs.matchAll(/BID_VOTE=([A-Za-z0-9+/=]{120,})/g)].map((m) =>
      JSON.parse(Buffer.from(m[1], "base64")),
    );
    assert.equal(votes.length, 2);
    assert.notEqual(votes[0].host, votes[1].host);
    assert.notEqual(votes[0].key, votes[1].key);
    assert.equal(votes[0].terms, votes[1].terms);
    for (const v of votes) {
      assert.equal(v.stage, id);
      assert.equal(v.runId, String(job.databaseId));
      assert.equal(scValToNative(xdr.ScVal.fromXDR(v.terms, "base64")).budget, post);
    }
    run.workflow = job.headSha;
    return votes;
  }
  throw Error("No completed job");
}
for (let j = 0; ; j++) {
  try {
    run.votes = await witnesses();
    break;
  } catch (e) {
    console.warn("Witness retry", String(e.message).slice(0, 280));
    if (j >= 2) throw e;
    await sleep(13000);
  }
}
const voteArgs = (votes) =>
  votes.map((v) =>
    map({ key: nativeToScVal(Buffer.from(v.key, "hex")), sig: nativeToScVal(Buffer.from(v.sig, "base64")) }),
  );
const cert = await call("guarded", "certify", lender, "certify", voteArgs(run.votes));
console.log("certified", cert);
if (ticket) {
  const result = await issued;
  if (result.error) throw result.error;
  const { checkTicket } = await import("./src/ticket.ts");
  const terms = createHash("sha256").update(Buffer.from(run.votes[0].terms, "base64")).digest("hex");
  run.ticket = result.t;
  const limit = await checkTicket(run.ticket, terms);
  const proposal = nativeToScVal(Buffer.from(run.ticket.proposal, "hex"));
  const signature = nativeToScVal(Buffer.from(run.ticket.signature, "base64"));
  const { marketBook } = await import("./src/underwrite.ts");
  const book = marketBook(run.ticket.file.proposal);
  const admit = (name, shock) =>
    call("guarded", name, lender, "admit", [
      proposal,
      i(limit),
      signature,
      book,
      nativeToScVal(shock, { type: "u32" }),
    ]);
  const denied = await admit("stricter", 3801);
  assert.equal(denied.accepted, false);
  assert(denied.screen.ceiling < limit);
  const accepted = await admit("admit", 3800);
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.screen.ceiling, limit);
  console.log("Soroban recomputed", denied.screen.ceiling, accepted.screen.ceiling);
  const attempt = async (label, amount, expected) => {
    const paid = await call("guarded", label, user.first, "execute", [proposal, i(amount)]);
    console.log("Requested", String(amount), "result", String(paid));
    assert.equal(paid, expected);
  };
  await attempt("excess", limit + 1n, -1n);
  if (external) {
    const { executeTestnet } = await import("@splitproof/sdk/stellar-testnet");
    const { decimal } = await import("./src/exit-model.ts");
    const a = done("guarded-post").value;
    const order = {
      network: "testnet",
      stage: id,
      pool: a.pool,
      asset: a.usd,
      lender: lender.address,
      borrower: user.first.address,
      proposalHash: run.ticket.proposal,
      amount: decimal(limit),
    };
    let prompts = 0;
    const signer = (tx) => {
      prompts++;
      return user.first.sign(tx);
    };
    const blocked = async (document, opts, reason) => {
      const before = prompts;
      await assert.rejects(executeTestnet(document, opts, signer), reason);
      assert.equal(prompts, before);
      console.log("Before wallet", String(reason));
    };
    await blocked(run.ticket.file, order, /SIGNED_TICKET_REQUIRED/);
    await blocked(run.ticket, { ...order, amount: decimal(limit + 1n) }, /ABOVE_CEILING/);
    const paid = await record("guarded-paid", () => executeTestnet(run.ticket, order, signer), true);
    assert.equal(paid, limit);
    assert.equal(prompts, 1);
    await blocked(run.ticket, order, /ALREADY_USED/);
    console.log("SDK testnet paid once, one wallet prompt", String(paid));
  } else await attempt("paid", limit, limit);
  await attempt("duplicate", limit, -2n);
  const repaid = await call("guarded", "repay", user.first, "repay", [who(user.first), i(22000000)]);
  assert(repaid >= limit && repaid <= 22000000n);
  const until = done("guarded-post").ledger + 36;
  for (;;) {
    const n = until - (await patiently(() => server.getLatestLedger())).sequence;
    if (n <= 0) break;
    await sleep(Math.min(27000, n * 4600));
  }
  assert.equal(await call("guarded", "release", user.maker, "release"), post);
} else if (renewal) {
  const next = done("guarded-post").ledger + 60;
  const guard = (label, signer, method, args) => call("guarded", label, signer, method, args);
  const audit = (label) => record(label, () => send(lender, id, "audit", [], false));
  const draw = (k) => guard("draw-" + k, user[k], "draw", [who(user[k]), i(35000000)]);
  const repay = (k) => guard("repay-" + k, user[k], "repay", [who(user[k]), i(22000000)]);
  await draw("first");
  const fresh = await guard("renew", user.maker, "renew", [nativeToScVal(next, { type: "u32" })]);
  assert.equal(fresh.expires, next);
  assert.deepEqual(await audit("paused"), [next, false, 1, post, false]);
  run.newVotes = await witnesses();
  await guard("recertify", lender, "certify", voteArgs(run.newVotes));
  await draw("second");
  for (;;) {
    const n = next - (await patiently(() => server.getLatestLedger())).sequence;
    if (n <= 0) break;
    console.log("until expiry", n);
    await sleep(Math.min(30000, n * 4700));
  }
  assert.deepEqual(await audit("expired"), [next, true, 2, post, true]);
  if (liquidate) {
    const fills = [];
    for (const k of borrowers) {
      const block = await guard("start-" + k, lender, "start", [who(user[k])]);
      fills.push({ k, block, liquidator: await visitor() });
    }
    let remaining = post;
    for (const { k, block, liquidator } of fills) {
      for (;;) {
        const age = (await patiently(() => server.getLatestLedger())).sequence - block;
        assert(age < 385, "Auction window missed");
        if (age >= 173) break;
        console.log("waiting for auction", k, 173 - age);
        await sleep(Math.min(30000, (173 - age) * 3500));
      }
      const r = await guard("fill-" + k, liquidator, "fill", [who(user[k]), who(liquidator)]);
      remaining -= r.received;
      console.log(k, r.cash, r.sold, r.received, remaining);
      assert.equal(r.remaining, remaining);
      assert.equal(r.backstop, 0n);
      if (k === "first") assert.deepEqual(await audit("partial"), [next, true, 1, remaining, true]);
    }
    assert.deepEqual(await audit("settled"), [next, true, 0, remaining, true]);
    assert.equal(await guard("release", user.maker, "release"), remaining);
  } else {
    if (rescue) for (const k of borrowers) await guard("start-" + k, lender, "start", [who(user[k])]);
    await repay("first");
    assert.deepEqual(await audit("partial"), [next, true, 1, post, true]);
    await repay("second");
    assert.equal(await guard("release", user.maker, "release"), post);
  }
  assert.deepEqual(await audit("closed"), [next, true, 0, 0n, true]);
} else {
  const tasks = [];
  for (const side of sides)
    for (const k of borrowers) {
      const a = await call(side, "draw-" + k, user[k], "draw", [who(user[k]), i(35_000_000)]);
      console.log(side, k, a.paid, a.debt, a.shares);
    }
  const liquidator = await visitor();
  for (const side of sides)
    for (const k of borrowers) {
      const block = await call(side, "start-" + k, lender, "start", [who(user[k])]);
      const principal = done(side + "-draw-" + k).value.shares;
      let tick = 1;
      for (; tick < 400; tick++) {
        const sold = (688494n * BigInt(Math.min(tick, 200))) / 200n;
        const cash = (post * sold) / 1376988n;
        const cost = (principal * BigInt(Math.min(400 - tick, 200)) + 199n) / 200n;
        if (cash * 100n >= cost * 101n) break;
      }
      assert(tick < 400);
      tasks.push({ side, k, block, tick, goal: block + tick });
    }
  console.log(tasks);
  for (const { side, k, goal } of tasks.sort((a, b) => a.goal - b.goal)) {
    for (;;) {
      const { sequence } = await patiently(() => server.getLatestLedger());
      if (sequence >= goal) break;
      console.log(side, k, goal - sequence, "ledgers remaining");
      await sleep(Math.min(30000, (goal - sequence) * 3200));
    }
    const r = await call(side, "fill-" + k, liquidator, "fill", [who(user[k]), who(liquidator)]);
    console.log(r);
  }
  for (const side of sides) {
    const refund = await call(side, "release", user.maker, "release");
    console.log(side, "returned", refund);
  }
}
const published = {
  ...run,
  steps: run.steps.map(({ label, hash, ledger, time, preimage }) => ({
    label,
    hash,
    ledger,
    time,
    preimage,
  })),
};
if (!renewal) {
  const { verifyBids } = await import("./src/committed-proof.ts");
  await verifyBids(published);
}
await writeFile(file.replace(".json", "-receipts.json"), JSON.stringify(published, null, 2) + "\n");
console.log("Complete", file);
