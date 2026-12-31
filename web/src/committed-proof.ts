import { Address, Keypair, StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { check, type Step } from "./late-check.ts";
import { confirmedCall, readEvents } from "./policy-receipts.ts";
import { bid, quantity } from "./settlement.ts";
import { codeOf } from "./stage.ts";
import deployment from "../../deployments/testnet.json" with { type: "json" };

type Vote = {
  station: string;
  key: string;
  sig: string;
  host: string;
  ledger: number;
  stage: string;
  terms: string;
  runId: string;
};
export type BidRun = { steps: Step[]; votes: Vote[]; network: string; workflow: string; digest: string };
type People = Record<"first" | "second" | "maker" | "lender", string>;
export type Terms = {
  stage: string;
  pool: string;
  stock: string;
  usd: string;
  feed: string;
  backstop: string;
  people: People;
  budget: bigint;
  expires: number;
  protected: boolean;
  quantity: bigint;
};
type Fill = Record<
  "cash" | "sold" | "received" | "returned" | "reserved" | "remaining" | "moved" | "backstop" | "rate",
  bigint
> & { liquidator: string; user: string; pool: string };
type Loan = Record<"prior" | "debt" | "rate" | "paid" | "shares" | "cap", bigint> & { user: string };
export const marketWasm = "0e23b0525c85409b4e25979db5f431e9146709e65d99ee28116c6270d6344a8b";
const roles = ["first", "second"] as const;
const actors = ["lender", "maker", ...roles] as const;
const names = ["control", "guarded"];
const labels = [
  "upload",
  ...names.flatMap((a) => ["create", "seed", "post"].map((k) => a + "-" + k)),
  "guarded-certify",
  ...["draw", "start", "fill"].flatMap((k) =>
    (k === "fill" ? ["guarded", "control"] : names).flatMap((a) => roles.map((b) => [a, k, b].join("-"))),
  ),
  "control-release",
  "guarded-release",
];
const sc = (s: Step) => xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage, "base64").returnValue;
const value = (s: Step) => scValToNative(sc(s));
const hex = (raw: Uint8Array) => Array.from(raw, (v) => v.toString(16).padStart(2, "0")).join("");
const from64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const account = (s: string) => StrKey.isValidEd25519PublicKey(s);
const hash = /^[a-f0-9]{64}$/;
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
const scale = 1_000_000_000_000n;
const limit = (((bid * 95n) / 100n) * 9n) / 10n;

export function event(s: Step, contract: string, name: string, from: string | number, to: string) {
  const matches = readEvents(s.preimage).filter(
    (e) => e.contract === contract && e.topics[0] === name && e.topics[1] === from && e.topics[2] === to,
  );
  check(matches.length === 1, s.label + " " + name);
  return matches[0].data;
}
export function payment(s: Step, asset: string, from: string, to: string, amt: bigint) {
  check(event(s, asset, "transfer", from, to).amount === amt, s.label + " transfer");
}

export function checkVotes(run: BidRun, post: Step, stage: string, certification = run.steps[7]) {
  const [a, b] = run.votes;
  check(
    run.votes.length === 2 &&
      a.key !== b.key &&
      a.host !== b.host &&
      a.runId === b.runId &&
      /^\d+$/.test(a.runId) &&
      [a.station, b.station].sort().join() === "north,south",
    "separate jobs",
  );
  const terms = sc(post);
  for (const v of run.votes) {
    check(
      hash.test(v.key) &&
        hash.test(v.host) &&
        v.stage === stage &&
        v.ledger >= post.ledger &&
        v.ledger <= certification.ledger &&
        v.terms === terms.toXDR("base64"),
      "witness context",
    );
    const bytes = Uint8Array.from(v.key.match(/../g)!, (x) => parseInt(x, 16));
    const key = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(bytes));
    check(key.verify(terms.toXDR(), from64(v.sig)), "witness signature");
  }
  return a.runId;
}

export function replayBids(run: BidRun) {
  const { steps } = run;
  check(
    run.network === "testnet" && run.digest === marketWasm && /^[a-f0-9]{40}$/.test(run.workflow),
    "network and build",
  );
  check(
    steps.length === labels.length && new Set(steps.map((s) => s.hash)).size === steps.length,
    "complete recording",
  );
  steps.forEach((s, i) =>
    check(
      s.label === labels[i] &&
        hash.test(s.hash) &&
        (!i || (s.ledger > steps[i - 1].ledger && s.time > steps[i - 1].time)),
      labels[i],
    ),
  );
  check(hex(value(steps[0])) === marketWasm && value(steps[7]) === limit, "upload and certification");
  function arm(guard: boolean) {
    const step = (label: string) => steps[labels.indexOf((guard ? "guarded-" : "control-") + label)];
    const post = step("post"),
      seed = step("seed"),
      release = step("release");
    const terms: Terms = value(post),
      initial: Terms = value(seed);
    const { pool, people, stage, stock, usd, expires } = terms;
    const ids = [stage, pool, stock, usd, terms.feed];
    check(
      new Set(ids).size === 5 &&
        ids.every((id) => StrKey.isValidContract(id)) &&
        terms.backstop === deployment.backstop &&
        terms.protected === guard &&
        value(step("create")) === stage &&
        terms.quantity === quantity &&
        terms.budget === bid &&
        expires === post.ledger + 1100,
      "terms",
    );
    check(
      initial.budget === 0n &&
        initial.expires === 0 &&
        initial.pool === pool &&
        initial.stage === stage &&
        initial.usd === usd &&
        initial.stock === stock &&
        initial.feed === terms.feed &&
        initial.quantity === quantity &&
        initial.protected === guard &&
        initial.backstop === terms.backstop,
      "seed",
    );
    check(
      new Set(actors.map((k) => people[k])).size === 4 &&
        actors.every((k) => account(people[k]) && people[k] === initial.people[k]),
      "different signers",
    );
    payment(seed, usd, people.lender, pool, 2000000000n);
    payment(post, usd, people.maker, stage, bid);
    let shares = 0n,
      used = 0n,
      bad = 0n,
      backstop = 0n;
    const loans = roles.map((role) => {
      const user = people[role],
        draw = step("draw-" + role),
        start = step("start-" + role),
        fill = step("fill-" + role);
      const l: Loan = value(draw),
        r: Fill = value(fill);
      const paid = guard ? limit / 2n - 1n : 35000000n;
      check(
        l.user === user &&
          l.paid === paid &&
          l.cap === (guard ? limit : 70000010n) &&
          l.rate >= scale &&
          l.shares === ceil(paid * scale, l.rate) &&
          l.prior === ceil(shares * l.rate, scale),
        "draw and prior debt",
      );
      shares += l.shares;
      check(
        l.debt === ceil(shares * l.rate, scale) && l.debt <= l.cap && start.ledger + 450 < expires,
        "aggregate debt",
      );
      payment(draw, stock, user, pool, quantity / 2n);
      payment(draw, usd, pool, user, paid);
      const [pct, auction] = event(start, pool, "new_auction", 0, user);
      const ticks = fill.ledger - auction.block;
      check(
        pct === 100 &&
          auction.lot[stock] === quantity / 2n &&
          auction.bid[usd] === l.shares &&
          auction.block === start.ledger + 1 &&
          value(start) === auction.block &&
          ticks > 0 &&
          ticks < 400 &&
          fill.ledger < expires,
        "auction window",
      );
      const [filler, percent, filled] = event(fill, pool, "fill_auction", 0, user);
      const sold = ((quantity / 2n) * BigInt(Math.min(ticks, 200))) / 200n;
      const debt = ceil(l.shares * BigInt(Math.min(400 - ticks, 200)), 200n);
      check(
        account(filler) &&
          actors.every((k) => people[k] !== filler) &&
          filler === r.liquidator &&
          r.user === user &&
          r.pool === pool &&
          percent === 100n &&
          filled.lot[stock] === sold &&
          filled.bid[usd] === debt,
        "Blend fill",
      );
      const proceeds = (bid * sold) / quantity,
        repaid = ceil(debt * r.rate, scale);
      used += proceeds;
      check(
        r.sold === sold &&
          r.returned === quantity / 2n - sold &&
          r.rate >= l.rate &&
          proceeds === r.received &&
          repaid === r.cash &&
          proceeds >= repaid &&
          used <= bid &&
          r.reserved === bid - used &&
          r.remaining === bid - used,
        "bid consumption",
      );
      payment(fill, stock, pool, stage, sold);
      payment(fill, stock, stage, people.maker, sold);
      payment(fill, usd, filler, pool, 100000000n);
      payment(fill, usd, pool, stage, 100000000n - repaid);
      payment(fill, usd, stage, filler, 100000000n - repaid + proceeds);
      check(r.moved === l.shares - debt, "debt change");
      if (r.moved > 0n) check(event(fill, pool, "bad_debt", user, usd) === r.moved, "transfer to backstop");
      bad += r.moved;
      backstop = ceil(bad * r.rate, scale);
      check(r.backstop === backstop, "cumulative backstop debt");
      return {
        user,
        paid,
        sold,
        proceeds,
        repaid,
        seconds: fill.time - start.time,
        loan: draw.hash,
        auction: start.hash,
        fill: fill.hash,
        filler: r.liquidator,
      };
    });
    const refund = bid - used;
    check(value(release) === refund && loans[0].filler === loans[1].filler, "unused funds");
    if (refund) payment(release, usd, stage, people.maker, refund);
    return {
      pool,
      people,
      stage,
      stock,
      usd,
      feed: terms.feed,
      budget: bid,
      refund,
      backstop,
      offer: post.hash,
      release: release.hash,
      loans,
    };
  }
  const control = arm(false),
    guarded = arm(true);
  check(
    control.pool !== guarded.pool &&
      control.stage !== guarded.stage &&
      control.loans[0].filler === guarded.loans[0].filler &&
      actors.every((k) => control.people[k] === guarded.people[k]),
    "matched experiment",
  );
  const runId = checkVotes(run, steps[6], guarded.stage);
  return { runId, signatures: run.votes.length, count: steps.length, control, guarded };
}

export async function verifyBids(run: BidRun, onProgress?: (n: number) => void) {
  const { control, guarded } = replayBids(run);
  const h = deployment.wasm;
  for (const a of [control, guarded]) {
    const ids = [a.stage, a.pool, a.stock, a.usd, a.feed],
      expected = [marketWasm, h.blend_pool_v2, h.share_token, h.share_token, h.demo_feed];
    const actual = await Promise.all(ids.map((id) => codeOf(id)));
    check(
      actual.every((v, i) => v === expected[i]),
      "deployed code",
    );
  }
  let done = 0;
  for (let i = 0; i < run.steps.length; i += 3)
    await Promise.all(
      run.steps.slice(i, i + 3).map(async (s) => {
        const [side, op, k] = s.label.split("-");
        const a = side === "guarded" ? guarded : control;
        const user = a.people[k as "first" | "second"],
          filler = a.loans[0].filler;
        const source =
          op === "draw"
            ? user
            : op === "fill"
              ? filler
              : op === "release" || op === "post"
                ? a.people.maker
                : a.people.lender;
        const f = await confirmedCall(s, source);
        if (side === "upload") check(f.type === "hostFunctionTypeUploadContractWasm", "upload");
        else if (op === "create") {
          if (f.type !== "hostFunctionTypeCreateContractV2") throw Error("Expected deployment");
          const { executable, constructorArgs } = f.createContractV2;
          const v = constructorArgs.map((x) => scValToNative(x));
          check(
            executable.type === "contractExecutableWasm" &&
              hex(executable.wasmHash.value) === marketWasm &&
              actors.every((k) => v[0][k] === a.people[k]) &&
              hex(v[1]) === h.share_token &&
              hex(v[2]) === h.blend_pool_v2 &&
              hex(v[3]) === h.demo_feed &&
              v[4] === deployment.backstop &&
              v[5] === (a === guarded),
            "deployment",
          );
        } else {
          if (f.type !== "hostFunctionTypeInvokeContract") throw Error("Expected call");
          const call = f.invokeContract;
          const args = call.args.map((x) => scValToNative(x));
          check(
            Address.fromScAddress(call.contractAddress).toString() === a.stage &&
              call.functionName.toString() === op,
            "method",
          );
          if (op === "certify")
            check(
              args.length === 2 &&
                run.votes.every(
                  (v, j) => hex(args[j].key) === v.key && hex(args[j].sig) === hex(from64(v.sig)),
                ),
              "enrolled keys",
            );
          else {
            const expected =
              op === "post"
                ? [bid, 1100]
                : op === "draw"
                  ? [user, 35000000n]
                  : op === "start"
                    ? [user]
                    : op === "fill"
                      ? [user, filler]
                      : [];
            check(
              args.length === expected.length && expected.every((x, j) => x === args[j]),
              "call arguments",
            );
          }
        }
        done += 1;
        onProgress?.(done);
      }),
    );
  return done;
}
