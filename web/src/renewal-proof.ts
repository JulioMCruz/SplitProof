import { Address, StrKey, xdr, scValToNative } from "@stellar/stellar-sdk";
import { check } from "./late-check.ts";
import { event, checkVotes, payment, type Terms, type BidRun } from "./committed-proof.ts";
import { bid, quantity } from "./settlement.ts";
import { codeOf } from "./stage.ts";
import { confirmedCall } from "./policy-receipts.ts";
import deployment from "../../deployments/testnet.json" with { type: "json" };
export const renewalHash = "7fb230c516534f1ae587153073aff8c652554e6ffca53571672dd2a66de58c74";
export type Renewal = BidRun & { newVotes: BidRun["votes"] };
export const rescueHash = "8ad5ebb34d6fa4254bfcecf34e6d1d5fc59056bc9dc6926e7e0551a4bfe679be";
const base =
  "upload guarded-create guarded-seed guarded-post guarded-certify guarded-draw-first guarded-renew paused guarded-recertify guarded-draw-second expired guarded-repay-first partial guarded-repay-second guarded-release closed".split(
    " ",
  );
const hex = (raw: Uint8Array) => Array.from(raw, (v) => v.toString(16).padStart(2, "0")).join("");
const roles = ["maker", "lender", "first", "second"] as const;
export function replayRenewal(run: Renewal) {
  const s = run.steps;
  const mode =
    run.digest === rescueHash ? "rescue" : s[11]?.label === "guarded-start-first" ? "liquidation" : "renewal";
  const liquidate = mode === "liquidation";
  const rescue = mode === "rescue";
  const digest = rescue ? rescueHash : renewalHash;
  const labels =
    mode === "renewal"
      ? base
      : [
          ...base.slice(0, 11),
          "guarded-start-first",
          "guarded-start-second",
          ...(rescue
            ? base.slice(11)
            : [
                "guarded-fill-first",
                "partial",
                "guarded-fill-second",
                "settled",
                "guarded-release",
                "closed",
              ]),
        ];
  const release = labels.length - 2;
  check(/^[0-9a-f]{40}$/.test(run.workflow), "witness revision");
  check(
    run.network === "testnet" &&
      run.digest === digest &&
      s.length === labels.length &&
      new Set(s.map((r) => r.hash)).size === s.length,
    "testnet recording",
  );
  s.forEach((r, i) =>
    check(
      r.label === labels[i] &&
        Number.isSafeInteger(r.ledger) &&
        r.ledger > 0 &&
        Number.isSafeInteger(r.time) &&
        r.time > 0 &&
        /^[0-9a-f]{64}$/.test(r.hash) &&
        (!i || (r.ledger > s[i - 1].ledger && r.time > s[i - 1].time)),
      "ordered receipts",
    ),
  );
  const v = s.map((r) =>
    scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(r.preimage, "base64").returnValue),
  );
  const a: Terms = v[3],
    b: Terms = v[6];
  const { people, stage, pool, usd, stock } = a;
  check(
    hex(v[0]) === digest &&
      v[1] === stage &&
      v[2].stage === stage &&
      v[2].budget === 0n &&
      v[2].pool === pool &&
      v[2].expires === 0 &&
      [stage, pool, stock, usd, a.feed].every((c) => StrKey.isValidContract(c)) &&
      new Set([stage, pool, stock, usd, a.feed]).size === 5 &&
      roles.every((k) => v[2].people[k] === people[k]) &&
      ["stock", "usd", "feed", "quantity", "protected", "backstop"].every((k) => v[2][k] === v[3][k]),
    "deployment",
  );
  check(
    roles.every((k) => StrKey.isValidEd25519PublicKey(people[k]) && people[k] === b.people[k]) &&
      new Set(roles.map((k) => people[k])).size === 4,
    "distinct signers",
  );
  check(
    a.budget === bid &&
      a.quantity === quantity &&
      a.protected === true &&
      a.backstop === deployment.backstop &&
      a.expires === s[3].ledger + 36 &&
      b.expires === s[3].ledger + 60 &&
      s[6].ledger < a.expires,
    "term dates",
  );
  check(
    (["stage", "pool", "backstop", "stock", "usd", "feed", "protected", "budget", "quantity"] as const).every(
      (k) => a[k] === b[k],
    ),
    "unchanged funding",
  );
  payment(s[2], usd, people.lender, pool, 2000000000n);
  payment(s[3], usd, people.maker, stage, bid);
  const first = checkVotes(run, s[3], stage, s[4]);
  const second = checkVotes({ ...run, votes: run.newVotes }, s[6], stage, s[8]);
  check(
    first !== second &&
      new Set([...run.votes, ...run.newVotes].map((v) => v.key)).size === 4 &&
      v[4] === 41868543n &&
      v[8] === v[4],
    "fresh signatures",
  );
  const audit = (i: number, expired: boolean, loans: number, cash: bigint, certified: boolean) => {
    const expected = [b.expires, expired, loans, cash, certified];
    check(
      v[i].length === 5 && expected.every((x, j) => x === v[i][j]) && s[i].ledger >= b.expires === expired,
      "audit " + labels[i],
    );
  };
  audit(7, false, 1, bid, false);
  audit(10, true, 2, bid, true);
  audit(release + 1, true, 0, 0n, true);
  let remaining = bid;
  const fills: {
    user: string;
    cash: bigint;
    received: bigint;
    sold: bigint;
    seconds: number;
    remaining: bigint;
    liquidator: string;
  }[] = [];
  const repayments: bigint[] = [];
  const offset = mode === "renewal" ? 0 : 2;
  for (const [i, j, user, until] of [
    [5, 11 + offset, people.first, a.expires],
    [9, 13 + offset, people.second, b.expires],
  ] as const) {
    const l = v[i];
    check(
      s[i].ledger + 10 < until &&
        l.user === user &&
        l.cap === v[4] &&
        l.paid === 20934270n &&
        l.debt <= l.cap &&
        l.rate >= 1000000000000n &&
        l.shares === 20934270n &&
        l.prior ===
          ((i === 5 ? 0n : (v[5].shares as bigint)) * BigInt(l.rate) + 999999999999n) / 1000000000000n &&
        l.debt ===
          (((i === 5 ? 0n : (v[5].shares as bigint)) + 20934270n) * BigInt(l.rate) + 999999999999n) /
            1000000000000n,
      "loan amounts",
    );
    payment(s[i], stock, user, pool, quantity / 2n);
    payment(s[i], usd, pool, user, l.paid);

    const start = i === 5 ? 11 : 12;
    if (mode !== "renewal") {
      const [pct, auction] = event(s[start], pool, "new_auction", 0, user);
      check(
        pct === 100 &&
          auction.lot[stock] === quantity / 2n &&
          auction.bid[usd] === l.shares &&
          auction.block === s[start].ledger + 1 &&
          v[start] === auction.block,
        "auction opens after expiry",
      );
    }
    if (liquidate) {
      const r = v[j];
      const [filler, pct, filled] = event(s[j], pool, "fill_auction", 0, user);
      const age = s[j].ledger - v[start];
      check(
        age > 0 &&
          age < 400 &&
          pct === 100n &&
          StrKey.isValidEd25519PublicKey(filler) &&
          !Object.values(people).includes(filler) &&
          r.user === user &&
          r.pool === pool &&
          r.liquidator === filler,
        "fill identity and window",
      );
      const sold = ((quantity / 2n) * BigInt(Math.min(age, 200))) / 200n;
      const received = (bid * sold) / quantity;
      const cash = (BigInt(l.shares) * BigInt(r.rate) + 999999999999n) / 1000000000000n;
      remaining -= received;
      check(
        r.sold === sold &&
          r.returned === quantity / 2n - sold &&
          filled.lot[stock] === sold &&
          filled.bid[usd] === l.shares &&
          r.rate >= l.rate &&
          r.cash === cash &&
          cash <= received &&
          r.received === received &&
          r.remaining === remaining &&
          remaining >= 0n &&
          r.reserved === remaining &&
          r.backstop === 0n &&
          r.moved === 0n,
        "full clearance and shared funds",
      );
      payment(s[j], stock, pool, stage, sold);
      payment(s[j], stock, stage, people.maker, sold);
      payment(s[j], usd, filler, pool, 100000000n);
      payment(s[j], usd, pool, stage, 100000000n - cash);
      payment(s[j], usd, stage, filler, 100000000n - cash + received);
      fills.push({
        user,
        cash,
        received,
        sold,
        remaining,
        liquidator: filler,
        seconds: s[j].time - s[start].time,
      });
    } else {
      check(v[j] >= l.paid && v[j] < 22000000n, "amount repaid");
      const [cash, shares] = event(s[j], pool, "repay", usd, user);
      check(cash === v[j] && shares === l.shares, "repayment clears all debt");
      if (rescue) check(event(s[j], pool, "delete_auction", 0, user) === null, "cancel auction");
      repayments.push(cash);
      payment(s[j], usd, user, pool, 22000000n);
      payment(s[j], usd, pool, user, 22000000n - v[j]);
      payment(s[j], stock, pool, user, quantity / 2n);
    }
    if (i === 5) audit(j + 1, true, 1, remaining, true);
  }
  if (liquidate) {
    audit(16, true, 0, remaining, true);
    check(fills[0].liquidator !== fills[1].liquidator, "separate fillers");
  }
  check(v[9].prior >= v[5].debt && v[release] === remaining, "prior debt and refund");
  if (remaining > 0n) payment(s[release], usd, stage, people.maker, remaining);
  return {
    terms: b,
    runs: [first, second],
    seconds: s[release].time - s[10].time,
    count: s.length,
    repayments,
    fills,
    refund: remaining,
    mode,
    labels,
    digest,
  };
}
export async function verifyRenewal(run: Renewal, onProgress?: (n: number) => void) {
  const { terms: t, digest, labels, fills } = replayRenewal(run);
  const { lender, maker, first, second } = t.people;
  const h = deployment.wasm;
  const actual = await Promise.all([t.stage, t.pool, t.stock, t.usd, t.feed].map((id) => codeOf(id)));
  check(
    [digest, h.blend_pool_v2, h.share_token, h.share_token, h.demo_feed].every((v, i) => v === actual[i]),
    "deployed programs",
  );
  const methods = labels
    .map((x) => (x.startsWith("guarded-") ? x.split("-")[1] : x === "upload" ? "upload" : "audit"))
    .map((m) => (m === "recertify" ? "certify" : m));
  const borrower = (n: number) => (labels[n].endsWith("-first") ? first : second);
  const sources = methods.map((m, i) => {
    if (m === "post" || m === "renew" || m === "release") return maker;
    if (m === "draw" || m === "repay") return borrower(i);
    if (m === "fill") return fills[borrower(i) === first ? 0 : 1].liquidator;
    return lender;
  });
  let count = 0;
  for (let n = 0; n < run.steps.length; n += 3)
    await Promise.all(
      run.steps.slice(n, n + 3).map(async (s, offset) => {
        const i = n + offset,
          f = await confirmedCall(s, sources[i]);
        if (i === 0) check(f.type === "hostFunctionTypeUploadContractWasm", "upload");
        else if (i === 1) {
          if (f.type !== "hostFunctionTypeCreateContractV2") throw Error("Deployment missing");
          const { constructorArgs, executable } = f.createContractV2;
          const args = constructorArgs.map((x) => scValToNative(x));
          check(
            executable.type === "contractExecutableWasm" &&
              hex(executable.wasmHash.value) === digest &&
              roles.every((k) => args[0][k] === t.people[k]) &&
              hex(args[1]) === h.share_token &&
              hex(args[2]) === h.blend_pool_v2 &&
              hex(args[3]) === h.demo_feed &&
              args[4] === deployment.backstop &&
              args[5] === true,
            "constructor",
          );
        } else {
          if (f.type !== "hostFunctionTypeInvokeContract") throw Error("Missing invocation");
          const c = f.invokeContract,
            args = c.args.map((x) => scValToNative(x)),
            op = methods[i];
          check(
            Address.fromScAddress(c.contractAddress).toString() === t.stage &&
              c.functionName.toString() === op,
            "method",
          );
          if (op === "certify") {
            const votes = i === 4 ? run.votes : run.newVotes;
            check(
              args.length === 2 &&
                votes.every(
                  (v, j) =>
                    hex(args[j].key) === v.key &&
                    hex(args[j].sig) === hex(Uint8Array.from(atob(v.sig), (c) => c.charCodeAt(0))),
                ),
              "certification",
            );
          } else {
            const expected =
              op === "post"
                ? [bid, 36]
                : op === "renew"
                  ? [t.expires]
                  : op === "draw"
                    ? [sources[i], 35000000n]
                    : op === "start"
                      ? [borrower(i)]
                      : op === "fill"
                        ? [borrower(i), sources[i]]
                        : op === "repay"
                          ? [sources[i], 22000000n]
                          : [];
            check(args.length === expected.length && expected.every((x, j) => x === args[j]), "arguments");
          }
        }
        count++;
        onProgress?.(count);
      }),
    );
  return count;
}
