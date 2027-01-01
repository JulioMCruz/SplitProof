import { deskSteps, type People, type Desk, type SignedStep } from "./desk-steps.ts";
import { check } from "./late-check.ts";
import { confirmedCall } from "./policy-receipts.ts";
import { event, payment } from "./committed-proof.ts";
import { checksum } from "./permissions.ts";
import { depthTest } from "./blend-depth.ts";
import { units } from "./exit-model.ts";
import sample from "./blend-depth-sample.json" with { type: "json" };

export const recoveryHash = "88d51ebcea8a90914853a54f42160d00b040e486d564362df2a59703cc9d0054";
const recording = "183df8d4c9d7dd84509e4ba8a81f3b33de38a23c5d414c131ce50418eea1fd34";
const pricingId = "CBI3CVQKJ52MFQPX2DASU7X27Q47NSTJQ2NHUOVWIBJNT5THMY5RARV7";
type Arm = { contract: string; desk: Desk; due: number };
export type RecoveryRun = {
  network: string;
  digest: string;
  pricing: string;
  keeper: string;
  people: People;
  arms: { auction: Arm; vault: Arm };
  steps: SignedStep[];
};
const price = 100000000n,
  lot = 200000000n,
  loan = 85500000n;
const prior = 427500000n;
export function replayRecovery(run: RecoveryRun) {
  const { steps, arms, people, keeper, pricing } = run;
  const { first: B, second: C, maker, lender } = people;
  check(
    run.network === "testnet" &&
      run.digest === recoveryHash &&
      pricing === pricingId &&
      steps.length === 24 &&
      new Set(steps.map((s) => s.hash)).size === 24 &&
      new Set([B, C, maker, lender, keeper]).size === 5,
    "paired experiment",
  );
  check(
    new Set(
      [arms.auction, arms.vault].flatMap((a) => [
        a.contract,
        a.desk.pool,
        a.desk.stock,
        a.desk.usd,
        a.desk.feed,
      ]),
    ).size === 10,
    "separate pools",
  );
  const { uploadWasm, deploy, sources } = deskSteps(steps, people, pricing, recoveryHash);
  uploadWasm();
  const quote = (i: number) =>
    depthTest(sample.book, sample.book.positions[i].account, "100", 4500).scenario;
  check(
    units(quote(1).proposed) >= prior &&
      units(quote(1).sharedRoom) - prior >= loan &&
      units(quote(2).proposed) >= loan &&
      loan * 1000n === price * 855n,
    "admitted quantities",
  );
  function open(side: "vault" | "auction") {
    const vault = side === "vault";
    const { contract, desk, due } = arms[side];
    const { pool, stock, usd } = desk;
    const call = deploy(contract, desk, side + "-");
    const fund = call("fund", maker, "fund", 1, 600000000n, 4500);
    check(fund.v.expires === fund.s.ledger + 120, "funding window");
    payment(fund.s, usd, maker, contract, 600000000n);
    const b = call("B", B, "draw", 1, B, prior, "book");
    check(b.v.paid === prior && b.v.lot === 500000000n, "B principal");
    payment(b.s, usd, pool, B, prior);
    const repay = call("repay", B, "close", 1, B, false);
    check(
      repay.v.paid >= prior && repay.v.order.open === 0 && repay.v.order.locked === 500000000n,
      "B payoff",
    );
    payment(repay.s, usd, B, pool, 500000000n);
    payment(repay.s, usd, pool, B, 500000000n - repay.v.paid);
    call("terms", maker, "offer_c", vault);
    const take = call("C", C, "take_c", vault, due, price, "book");
    check(
      take.s.ledger < fund.v.expires &&
        take.v.committed === vault &&
        take.v.due === due &&
        due >= take.s.ledger + 6 &&
        due <= take.s.ledger + 30 &&
        take.auth.length === 1 &&
        take.auth[0].credentials.type === "sorobanCredentialsSourceAccount",
      "C agreed at draw",
    );
    const owner = vault ? contract : C;
    payment(take.s, usd, contract, maker, vault ? 500000000n : 600000000n);
    payment(take.s, stock, C, pool, lot);
    payment(take.s, usd, pool, C, loan);
    check(event(take.s, pool, "supply_collateral", stock, owner)[0] === lot, "position owner");
    const [amount, shares] = event(take.s, pool, "borrow", usd, owner);
    check(amount === loan && shares > 0n, "borrow event");
    const resolve = (label: string, code: number) => {
      const tx = call(label, keeper, "resolve");
      check(
        tx.auth.length === 0 && tx.v.code === code && (code === 1 ? tx.s.ledger < due : tx.s.ledger >= due),
        label + " permissionless",
      );
      if (code === 1 || code === 2)
        check(tx.events.length === 0 && tx.v.paid === 0n && tx.v.acquired === 0n, label + " no effect");
      return tx;
    };
    resolve("early", 1);
    const blocked = call("locked", maker, "release", 1);
    check(
      !blocked.v[0] && blocked.v[1] === 0n && blocked.v[2] === shares && !blocked.events.length,
      "maker blocked",
    );
    return { call, resolve, shares, pool, stock, usd, contract, take: take.s, fund: fund.s };
  }
  const a = open("auction"),
    v = open("vault");
  const start = a.resolve("start", 3);
  const [pct, auction] = event(start.s, a.pool, "new_auction", 0, C);
  check(
    pct === 100 &&
      auction.lot[a.stock] === lot &&
      auction.bid[a.usd] === a.shares &&
      auction.block === start.s.ledger + 1 &&
      start.v.block === auction.block,
    "auction start",
  );
  const settled = v.resolve("settle", 0);
  const x = settled.v;
  check(
    x.acquired === lot &&
      x.paid >= loan &&
      x.surplus > 0n &&
      x.paid + x.surplus === price &&
      x.shares === 0n &&
      x.left === 0n,
    "vault debt and change",
  );
  const [paid, shares] = event(settled.s, v.pool, "repay", v.usd, v.contract);
  check(paid === x.paid && shares === v.shares, "vault burned shares");
  payment(settled.s, v.usd, v.contract, v.pool, price);
  payment(settled.s, v.usd, v.pool, v.contract, x.surplus);
  payment(settled.s, v.usd, v.contract, C, x.surplus);
  payment(settled.s, v.stock, v.pool, v.contract, lot);
  payment(settled.s, v.stock, v.contract, maker, lot);
  v.resolve("again", 2);
  const fill = a.call("fill", maker, "buy");
  const y = fill.v;
  const tick = fill.s.ledger - auction.block;
  const [buyer, percent, filled] = event(fill.s, a.pool, "fill_auction", 0, C);
  check(
    tick >= 160 &&
      tick <= 200 &&
      buyer === maker &&
      percent === 100n &&
      filled.bid[a.usd] === a.shares &&
      filled.lot[a.stock] === (lot * BigInt(tick)) / 200n &&
      y.acquired === filled.lot[a.stock] &&
      y.code === 0 &&
      y.left + y.acquired === lot &&
      y.paid >= loan &&
      y.paid < price &&
      y.shares === 0n,
    "auction result",
  );
  const [cost, burned] = event(fill.s, a.pool, "repay", a.usd, maker);
  check(cost === y.paid && burned === a.shares, "auction burned shares");
  payment(fill.s, a.usd, maker, a.pool, price);
  payment(fill.s, a.usd, a.pool, maker, price - y.paid);
  payment(fill.s, a.stock, a.pool, maker, y.acquired);
  a.resolve("again", 2);
  check(sources.length === steps.length && checksum(run) === recording, "published recovery run");
  return {
    sources,
    tick,
    paid: BigInt(y.paid),
    acquired: BigInt(y.acquired),
    vaultPaid: BigInt(x.paid),
    change: BigInt(x.surplus),
    lockedSeconds: settled.s.time - v.fund.time,
    auctionSeconds: fill.s.time - start.s.time,
    vaultSeconds: settled.s.time - v.take.time,
    directSeconds: fill.s.time - a.take.time,
  };
}
export async function confirmRecovery(run: RecoveryRun, progress?: (n: number) => void) {
  const { sources } = replayRecovery(run);
  for (let i = 0; i < sources.length; i += 4) {
    await Promise.all(run.steps.slice(i, i + 4).map((s, j) => confirmedCall(s, sources[i + j])));
    progress?.(Math.min(i + 4, sources.length));
  }
  return sources.length;
}
