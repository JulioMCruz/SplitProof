import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash } from "node:crypto";
import { parseIntent, proposals, buildProposal } from "./proposal-api.ts";
import { seal } from "./sign-report.ts";
import { review } from "./account-review.ts";
import {
  exampleIntent,
  inspectProposal,
  verifyProposal,
  normalizeIntent,
  expiry,
  proposalQuery,
  type ProposalFile,
} from "../../sdk/src/proposal.ts";

const pair = generateKeyPairSync("ed25519");
const secret = pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
const pub = pair.publicKey.export({ format: "der", type: "spki" });
const key = {
  algorithm: "Ed25519",
  keyId: createHash("sha256").update(pub).digest("hex"),
  spki: pub.toString("base64"),
};
const url = "https://splitproof.cc/api/proposals?mode=example&borrower=A&amount=10";
const i = exampleIntent();
async function fixture() {
  const f = (await buildProposal(i))!;
  return { snapshot: f.snapshot, proposal: seal(f.payload, secret, key) };
}
test("Typed proposal request binds the exact sample, amount and reference", () => {
  assert.deepEqual(parseIntent(url), i);
  const expected = {
    ...exampleIntent(1),
    mode: "live" as const,
    reference: "f".repeat(32),
    shockBps: 3900,
    aprBps: 777,
  };
  assert.deepEqual(parseIntent("https://example.org/?" + proposalQuery(expected)), expected);
  assert.equal(normalizeIntent({ ...i, amount: "8.8885411" }).amount, "8.8885411");
});
test("Reject ambiguous or unsupported inputs before fetching a position", async () => {
  for (const link of [
    url + "&amount=20",
    url + "&price=2",
    url + "&aprBps=1e3",
    url + "&shockBps=10001",
    url + "&reference=free",
    url + "&accounts=" + i.account + "," + i.account,
    url.replace("example", "auto"),
    url.replace("=10", "=0"),
    url.replace("=10", "=10.00000001"),
    url.replace("=A", "=D"),
    url + "&snapshot=1",
  ]) {
    const r = await proposals(new Request(link));
    assert.equal(r.status, 400);
    assert.equal((await r.json()).proposal, null);
  }
  assert.equal((await proposals(new Request(url, { method: "POST" }))).status, 405);
});
test("Example signature is reproducible, bound to historical mode and never current", async () => {
  const doc = await fixture();
  assert.equal((await inspectProposal(doc, i, key)).state, "EXAMPLE");
  const local = review(doc.snapshot, { account: i.account, requested: i.amount, shockBps: 0, aprBps: 1000 });
  assert.deepEqual(doc.proposal.result.request, local.request);
  assert.equal(doc.proposal.result.interest30d, "0.0091352");
  assert.equal(doc.proposal.expiresAt, 0);
  await assert.rejects(verifyProposal(doc, i), /signature/);
  for (const patch of [
    { mode: "live" as const },
    { account: i.accounts[1] },
    { amount: "11" },
    { reference: "1".repeat(32) },
    { aprBps: 0 },
    { shockBps: 1 },
  ])
    await assert.rejects(inspectProposal(doc, { ...i, ...patch }, key));
});
test("Verifier rejects changed evidence, signature, amount, network, price and key", async () => {
  const v = await fixture();
  const mutations: ((d: typeof v) => void)[] = [
    (d) => {
      d.snapshot.ledger++;
    },
    (d) => {
      d.snapshot.entries[0].raw += "x";
    },
    (d) => {
      d.snapshot.accounts.reverse();
    },
    (d) => {
      d.proposal.result.request.proposed = "10.0000000";
    },
    (d) => {
      d.proposal.expiresAt++;
    },
    (d) => {
      d.proposal.ledger++;
    },
    (d) => {
      d.proposal.book.xlmPrice = "11";
    },
    (d) => {
      d.proposal.keyId = "fake";
    },
    (d) => {
      d.proposal.signature = "bad";
    },
    (d) => {
      d.snapshot.network = "testnet" as "public";
    },
  ];
  for (const change of mutations) {
    const d = structuredClone(v);
    change(d);
    await assert.rejects(inspectProposal(d, i, key));
  }
  const rec = (await buildProposal(i))!;
  rec.payload.result.request.proposed = "10.0000000";
  await assert.rejects(
    inspectProposal({ snapshot: v.snapshot, proposal: seal(rec.payload, secret, key) }, i, key),
    /Calculation/,
  );
});
test("Clock boundaries include the earlier price deadline, stale outputs are for replay only", async (t) => {
  const f = (await buildProposal(i))!;
  const live = { ...i, mode: "live" as const };
  t.mock.method(Date, "now", () => f.snapshot.at * 1000);
  const deadline = expiry("live", f.snapshot.at, f.payload.priceAt);
  assert.equal(deadline, f.snapshot.at + 60);
  assert.equal(expiry("live", 1000, 105), 1005);
  const doc: ProposalFile = {
    snapshot: f.snapshot,
    proposal: seal({ ...f.payload, intent: live, expiresAt: deadline }, secret, key),
  };
  assert.equal((await inspectProposal(doc, live, key)).state, "CURRENT");
  t.mock.method(Date, "now", () => deadline * 1000);
  assert.equal((await inspectProposal(doc, live, key)).state, "EXPIRED");
  await assert.rejects(
    buildProposal(live, async () => f.snapshot),
    /Stale/,
  );
});
test("Impossible source, source outage and missing issuer key cannot produce a signed result", async () => {
  const f = (await buildProposal(i))!;
  const live = { ...i, mode: "live" as const };
  assert.equal(await buildProposal(live, async () => ({ ...f.snapshot, quotes: [] })), null);
  await assert.rejects(
    buildProposal(live, async () => {
      throw Error("offline");
    }),
  );
  await assert.rejects(buildProposal(live, async () => ({ ...f.snapshot, accounts: [] })));
  const old = process.env.SPLITPROOF_REPORT_KEY;
  try {
    delete process.env.SPLITPROOF_REPORT_KEY;
    const r = await proposals(new Request(url));
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal((await r.json()).proposal, null);
  } finally {
    if (old) process.env.SPLITPROOF_REPORT_KEY = old;
  }
});
