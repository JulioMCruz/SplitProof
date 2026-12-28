// A fund's dividend on Stellar testnet, with real loans in Blend's own pool contract. The page and the
// terminal run the same steps. Nobody needs a wallet or a key: each run makes its own test accounts.
//
// The stand-in fund, tFUND, has the same switches as BENJI: its issuer approves every holder and can
// take shares back. The dollars are Circle's test USDC, bought on Stellar's own exchange.
//
//   for await (const { row, side, receipt, shares } of dividend()) …
//     One night, twice: 1,000,000 shares in a Blend pool, and 1,000,000 shares that go through the
//     vault first. `row` is a line of the receipts, `side` is "plain" or "vault", and `shares` is what
//     that borrower has now, when the step changed it. The last ones come back to its own account.
//     About a minute, and every step comes out as soon as Stellar confirms it.
//
//   for await (const { name, say, receipt } of fundDay("dividend")) …
//     One loan on a day when a share falls 4.75%: "dividend", "crash" or "mismatch".
//
//   let where: Contracts;
//   for await (const step of dividend((contracts) => (where = contracts))) …
//     The contracts of the run, as soon as they exist.

import { Address, Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { USDC, buyOnStellar } from "./exchange.ts";
import {
  UNIT,
  answer,
  newVisitor,
  patiently,
  read,
  send,
  type Answer,
  type Sent,
  type Visitor,
} from "./stage.ts";

export const FUND = deployment.fund;
const TFUND = new Asset("tFUND", FUND.issuer);

/** What each borrower starts with on the quiet night, and what each one borrows. */
export const SHARES = 1_000_000;
export const LOAN = 5_000;
/** The loan of the day with the fall: 500 shares, worth $23.98 each the day before. */
export const DAY = { shares: 500, before: 23.98, after: 22.84, paid: 1.143, loan: 10_000 };
/** What the lender puts in each pool. Blend lends out up to 95% of it. */
const LENT = { night: 5_400, day: 10_700 };
/** Dollars a borrower has of its own, for the interest. */
const SPARE = 10;

const SUPPLY = 0;
const SUPPLY_COLLATERAL = 2;
const WITHDRAW_COLLATERAL = 3;
const BORROW = 4;
const REPAY = 5;
/** Blend gives back no more than there is. */
const EVERYTHING = 10n ** 15n;

export type Side = "plain" | "vault";
export type Row = "deposit" | "borrow" | "dividend" | "payback" | "withdraw";
export type Receipt = { hash: string; name?: string };
export type Landed = { row: Row; side: Side; receipt: Receipt; shares?: number };

/** In the same order as the contract. */
const STORIES = ["night", "dividend", "crash", "mismatch"] as const;
type Story = (typeof STORIES)[number];
export const CASES = ["dividend", "crash", "mismatch"] as const;
export type Case = (typeof CASES)[number];
export type DayStep = {
  /** A few words for a link, and a sentence. */
  name: string;
  say: string;
  receipt: Receipt;
  /** What the pool said to somebody who tried to liquidate the loan. */
  answer?: Answer;
};

/** The contracts and accounts of one run. `plain` and its borrower are only there on the quiet night. */
export type Contracts = {
  vault: string;
  oracle: string;
  guarded: string;
  plain?: string;
  borrowers: Partial<Record<Side, string>>;
};
type Scene = { vault: string; oracle: string; guarded: string; plain: string | null };
type Request = [type: number, asset: string, amount: number | bigint];

/** One night of BENJI, with and without the vault. */
export const dividend = (opened: (contracts: Contracts) => void = () => {}) =>
  live<Landed>(async (land) => {
    const [owner, lender, ben, ana] = await accounts(4);
    const both = (row: Row, { hash }: { hash: string }, name?: string) => {
      const receipt = { hash, ...(name && { name }) };
      land({ row, side: "plain", receipt });
      land({ row, side: "vault", receipt });
    };

    const [{ hash: made, value: scene }] = await Promise.all([
      open(owner, "night"),
      prepare(ben),
      prepare(ana),
      buy(lender, 2 * LENT.night),
    ]);
    const plain = scene.plain!;
    opened(contracts(scene, { plain: ben.address, vault: ana.address }));
    const pools = [plain, scene.guarded];
    const lent = lend(lender, pools, LENT.night);
    land({ row: "deposit", side: "vault", receipt: { hash: made, name: "Vault approved" } });
    both("deposit", await approve(owner, [ben, ana]), "Approval");

    // From here on, each borrower goes at its own pace.
    await Promise.all([
      (async () => {
        const deposit = await submit(ben, plain, [SUPPLY_COLLATERAL, FUND.token, SHARES]);
        land({ row: "deposit", side: "plain", receipt: { hash: deposit.hash, name: "Deposit" } });
        await lent;
        const loan = await submit(ben, plain, [BORROW, FUND.usdc, LOAN]);
        land({ row: "borrow", side: "plain", receipt: { hash: loan.hash } });
      })(),
      (async () => {
        const { hash, value: tokens } = await deposit(ana, scene, SHARES);
        land({ row: "deposit", side: "vault", receipt: { hash, name: "Deposit" } });
        await lent;
        const loan = await submit(
          ana,
          scene.guarded,
          [SUPPLY_COLLATERAL, scene.vault, tokens],
          [BORROW, FUND.usdc, LOAN],
        );
        land({ row: "borrow", side: "vault", receipt: { hash: loan.hash } });
      })(),
    ]);

    // One transaction pays both, at the same rate.
    const paid = await stage(owner, "pay");
    const held = await sharesOf(scene.vault);
    land({ row: "dividend", side: "plain", receipt: { hash: paid.hash }, shares: SHARES });
    land({ row: "dividend", side: "vault", receipt: { hash: paid.hash }, shares: held });

    await Promise.all([
      (async () => {
        const { hash } = await submit(ben, plain, [REPAY, FUND.usdc, LOAN + 1]);
        land({ row: "payback", side: "plain", receipt: { hash } });
        const home = await submit(ben, plain, [WITHDRAW_COLLATERAL, FUND.token, EVERYTHING]);
        const shares = await sharesOf(ben.address);
        land({ row: "withdraw", side: "plain", receipt: { hash: home.hash }, shares });
      })(),
      (async () => {
        const { hash } = await submit(
          ana,
          scene.guarded,
          [REPAY, FUND.usdc, LOAN + 1],
          [WITHDRAW_COLLATERAL, scene.vault, EVERYTHING],
        );
        land({ row: "payback", side: "vault", receipt: { hash } });
        const home = await withdraw(ana, scene);
        const shares = await sharesOf(ana.address);
        land({ row: "withdraw", side: "vault", receipt: { hash: home.hash }, shares });
      })(),
      (async () => {
        // The pool never closed. Anyone can take the new shares into its price.
        const { hash } = await reopen(lender, scene);
        land({ row: "dividend", side: "vault", receipt: { hash, name: "New price" } });
      })(),
    ]);
  });

/** The same loan and the same fall. What it means depends on why the value fell. */
export const fundDay = (story: Case, opened: (contracts: Contracts) => void = () => {}) =>
  live<DayStep>(async (land) => {
    const [owner, lender, ana] = await accounts(3);
    const tell = (name: string, say: string, { hash }: { hash: string }, answer?: Answer) =>
      land({ name, say, receipt: { hash, name }, ...(answer && { answer }) });

    const [{ value: scene }] = await Promise.all([
      open(owner, story),
      prepare(ana),
      buy(lender, LENT.day),
    ]);
    opened(contracts(scene, { vault: ana.address }));
    const lent = lend(lender, [scene.guarded], LENT.day);
    tell("Approval", "The fund approves the borrower, as it did with the vault", await approve(owner, [ana]));
    const { value: tokens } = await deposit(ana, scene, DAY.shares);
    await lent;
    const loan = await submit(
      ana,
      scene.guarded,
      [SUPPLY_COLLATERAL, scene.vault, tokens],
      [BORROW, FUND.usdc, DAY.loan],
    );
    const worth = (DAY.shares * DAY.before).toLocaleString("en-US");
    tell("Loan", `$${DAY.loan.toLocaleString("en-US")} on shares worth $${worth}`, loan);

    if (story !== "crash") {
      tell("Announcement", `The fund announces $${DAY.paid} per share`, await stage(owner, "announce"));
    }
    const fall = await stage(owner, "fall");
    tell("Fall", `A share goes from $${DAY.before} to $${DAY.after}`, fall);
    const strike = async () => {
      const args = [account(owner.address), account(ana.address)];
      const { hash, value } = await patiently(() =>
        send<number>(owner, FUND.stage, "strike", args),
      );
      const said = answer(value);
      tell("Liquidation", `Somebody tries to liquidate: ${WORDS[said]}`, { hash }, said);
    };
    await strike();
    if (story === "crash") return;

    const some = story === "mismatch" ? "Only a tenth of the new shares arrives" : "The new shares arrive";
    tell("Dividend", some, await stage(owner, "pay"));
    if (story === "dividend") {
      tell("New price", "Anyone can open it again: the shares explain the fall", await reopen(lender, scene));
    }
    await strike();
    const paid = await submit(
      ana,
      scene.guarded,
      [REPAY, FUND.usdc, DAY.loan + 1],
      [WITHDRAW_COLLATERAL, scene.vault, EVERYTHING],
    );
    tell("Pay back", "The borrower pays the loan back", paid);
  });

export const WORDS: Record<Answer, string> = {
  "went-through": "done, part of the collateral is for sale",
  "no-price": "refused, there is no price",
  "healthy-loan": "refused, the loan is healthy",
  "not-enough-collateral": "refused, not enough collateral",
  "in-liquidation": "refused, it is already for sale",
  other: "refused",
};

/** Shares of tFUND that an account or a contract holds. */
export async function sharesOf(address: string): Promise<number> {
  const units: bigint = await patiently(() => read(FUND.token, "balance", [account(address)]));
  return Number(units) / UNIT;
}

const accounts = (count: number) =>
  Promise.all(Array.from({ length: count }, () => patiently(newVisitor))) as Promise<
    [Visitor, Visitor, Visitor, Visitor]
  >;

const contracts = ({ vault, oracle, guarded, plain }: Scene, borrowers: Contracts["borrowers"]) => ({
  vault,
  oracle,
  guarded,
  ...(plain && { plain }),
  borrowers,
});

/** Ready to hold the fund's shares, with a few dollars for the interest. */
const prepare = (borrower: Visitor) =>
  buyOnStellar(borrower, [{ asset: TFUND }, { asset: USDC, amount: `${SPARE}`, most: "100" }]);

const buy = (lender: Visitor, dollars: number) =>
  buyOnStellar(lender, [{ asset: USDC, amount: `${dollars}`, most: "9500" }]);

async function lend(lender: Visitor, pools: string[], dollars: number) {
  for (const pool of pools) await submit(lender, pool, [SUPPLY, FUND.usdc, dollars]);
}

/** New contracts for this run. The fund approves the vault in the same transaction. */
const open = (owner: Visitor, story: Story): Promise<Sent<Scene>> =>
  stage<Scene>(owner, "open", nativeToScVal(STORIES.indexOf(story), { type: "u32" }));

const approve = (owner: Visitor, borrowers: Visitor[]) =>
  stage(owner, "approve", xdr.ScVal.scvVec(borrowers.map(({ address }) => account(address))));

const stage = <T = void>(owner: Visitor, method: string, ...args: xdr.ScVal[]): Promise<Sent<T>> =>
  patiently(() => send<T>(owner, FUND.stage, method, [account(owner.address), ...args]));

/** Into the vault. The answer is how many of its tokens the shares are worth. */
const deposit = (who: Visitor, { vault }: Scene, shares: number) =>
  patiently(() => send<bigint>(who, vault, "deposit", [account(who.address), units(shares)]));

async function withdraw(who: Visitor, { vault }: Scene) {
  const tokens: bigint = await patiently(() => read(vault, "balance", [account(who.address)]));
  const args = [account(who.address), units(tokens)];
  return patiently(() => send<bigint>(who, vault, "withdraw", args));
}

/** SplitProof checks the numbers itself, so this needs nobody's permission. */
const reopen = (who: Visitor, { oracle, vault }: Scene) =>
  patiently(() => send(who, oracle, "reopen", [account(vault)], false));

function submit(who: Visitor, pool: string, ...requests: Request[]): Promise<Sent<unknown>> {
  const me = account(who.address);
  const list = requests.map(([type, asset, amount]) =>
    nativeToScVal(
      { address: new Address(asset), amount: whole(amount), request_type: type },
      { type: { address: ["symbol", null], amount: ["symbol", "i128"], request_type: ["symbol", "u32"] } },
    ),
  );
  return patiently(() => send(who, pool, "submit", [me, me, me, xdr.ScVal.scvVec(list)]));
}

const account = (address: string) => new Address(address).toScVal();
/** Numbers are shares or dollars, and big ones are already in units. */
const whole = (amount: number | bigint) =>
  typeof amount === "bigint" ? amount : BigInt(Math.round(amount * UNIT));
const units = (amount: number | bigint) => nativeToScVal(whole(amount), { type: "i128" });

/** Runs `steps`, and hands over each thing it tells as soon as it does. */
async function* live<T>(steps: (tell: (step: T) => void) => Promise<void>): AsyncGenerator<T> {
  const told: T[] = [];
  let wake = () => {};
  let over = false;
  const running = steps((step) => {
    told.push(step);
    wake();
  }).finally(() => {
    over = true;
    wake();
  });
  // The error comes out at the end, after everything that did happen.
  running.catch(() => {});
  while (true) {
    while (told.length) yield told.shift()!;
    if (over) break;
    await new Promise<void>((done) => (wake = done));
  }
  await running;
}
