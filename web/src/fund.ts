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
//     One loan on a day when a share falls 4.75%: "dividend", "crash" or "mismatch". On the day of the
//     dividend, the same loan in Blend alone goes beside it.
//
//   for await (const { name, say, receipt } of liquidation()) …
//     The crash until everybody is home: a liquidator that the fund approved buys a part of the loan,
//     and leaves the vault with shares. About 17 minutes, because Blend's sale starts at nothing.
//
//   let where: Contracts;
//   for await (const step of dividend((contracts) => (where = contracts))) …
//     The contracts of the run, as soon as they exist.

import { Address, Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { USDC, buyOnStellar } from "./exchange.ts";
import { openPool } from "./pool-alone.ts";
import {
  UNIT,
  answer,
  newVisitor,
  patiently,
  read,
  send,
  server,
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
export const LENT = { night: 5_400, day: 10_700 };
/**
 * What the liquidator does. It buys `part` percent of the loan once the collateral on offer is worth
 * `reward` more than the debt, and it has a few dollars more than that for the interest. Blend's sale
 * moves by `step` every ledger: for 200 ledgers it offers more collateral for the same debt, and then
 * the same collateral for less of the debt. A test in contracts/oracle/tests/mainnet.rs checks that.
 */
export const SALE = { part: 60, reward: 0.01, step: 0.005, dollars: 6_100 };
/** Dollars a borrower has of its own, for the interest. */
export const SPARE = 10;

const SUPPLY = 0;
const WITHDRAW = 1;
const SUPPLY_COLLATERAL = 2;
const WITHDRAW_COLLATERAL = 3;
const BORROW = 4;
const REPAY = 5;
const FILL_LIQUIDATION = 6;
/** The first kind of sale in Blend: a loan that is not healthy. */
const LOAN_SALE = 0;
/** Blend gives back no more than there is. */
const EVERYTHING = 10n ** 15n;

export type Side = "plain" | "vault";
export type Row = "deposit" | "borrow" | "dividend" | "payback" | "withdraw";
/** `side` is only there on the day of the dividend, for what happens in Blend alone. */
export type Receipt = { hash: string; name?: string; side?: "plain" };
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

/** The contracts and accounts of one run. The crash and the mismatch have no `plain` pool. */
export type Contracts = {
  vault: string;
  oracle: string;
  guarded: string;
  plain?: string;
  borrowers: Partial<Record<Side, string>>;
};
/** The contracts and accounts of a liquidation. */
export type Sale = Record<"vault" | "oracle" | "guarded" | "borrower" | "liquidator" | "lender", string>;
/** What is on offer right now, in dollars, and the ledger of the sale in which it is worth it. */
export type Offer = { ledger: number; of: number; worth: number; debt: number };
type Scene = { vault: string; oracle: string; feed: string; guarded: string; plain: string | null };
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
    both("deposit", await approve(owner, [ben.address, ana.address]), "Approval");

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

    const setUp = open(owner, story);
    const beside = story === "dividend" ? setUp.then(({ value }) => blendAlone(value, land)) : null;
    // The error comes out when somebody waits for it below.
    beside?.catch(() => {});
    const [{ value: scene }] = await Promise.all([setUp, prepare(ana), buy(lender, LENT.day)]);
    opened(contracts(scene, { vault: ana.address }));
    const lent = lend(lender, [scene.guarded], LENT.day);
    tell("Approval", "The fund approves the borrower, as it did with the vault", await approve(owner, [ana.address]));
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

    const alone = await beside;
    if (alone) opened(contracts({ ...scene, plain: alone.pool }, { plain: alone.borrower, vault: ana.address }));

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
    await Promise.all([strike(), alone?.strike()]);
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

/**
 * The same shares and the same loan in Blend alone, at the values that `feed` publishes for both pools.
 *
 * The stage only opens and approves a pool like this one on the quiet night. So an ordinary account opens
 * it, and the fund approves the borrower and the pool as the borrowers of two other runs that go no
 * further. It gives 500 shares to whoever it approves, so the pool also holds 500 outside of the loan.
 */
async function blendAlone({ feed }: Scene, land: (step: DayStep) => void) {
  const [owner, lender, ben] = await accounts(3);
  const tell = (name: string, say: string, { hash }: { hash: string }, answer?: Answer) =>
    land({ name, say, receipt: { hash, name, side: "plain" }, ...(answer && { answer }) });

  const [pool] = await Promise.all([
    openPool(owner, "Blend alone", feed, FUND.token, FUND.usdc),
    buy(lender, LENT.day).then(() => open(lender, "crash")),
    prepare(ben).then(() => open(ben, "crash")),
  ]);
  const [approval, welcome] = await Promise.all([
    approve(lender, [ben.address]),
    approve(ben, [pool]),
  ]);
  tell("Approval", "The fund approves the borrower in Blend alone too", approval);
  tell("Pool approved", "And that pool, because it holds the shares itself", welcome);
  await lend(lender, [pool], LENT.day);
  const loan = await submit(
    ben,
    pool,
    [SUPPLY_COLLATERAL, FUND.token, DAY.shares],
    [BORROW, FUND.usdc, DAY.loan],
  );
  tell("Loan", "The same loan on the same shares in Blend alone", loan);

  const strike = async () => {
    const sale = await sell(owner, pool, ben.address, FUND.token);
    tell("Liquidation", `In Blend alone, somebody liquidates: ${WORDS["went-through"]}`, sale, "went-through");
  };
  return { pool, borrower: ben.address, strike };
}

/** Put a part of a loan up for sale. Blend refuses when the loan is healthy, and then this fails. */
const sell = (who: Visitor, pool: string, borrower: string, collateral: string) =>
  patiently(() =>
    send<Auction>(
      who,
      pool,
      "new_auction",
      [u32(LOAN_SALE), account(borrower), list(FUND.usdc), list(collateral), u32(SALE.part)],
      false,
    ),
  );

/**
 * The crash again, until everybody is home. `offered` gets what is on offer every few seconds.
 *
 * The fund's issuer is the stage, and it approves the borrowers of each run. So the liquidator is also
 * the borrower of another run that goes no further, and has the shares that borrowers get.
 */
export const liquidation = (opened: (sale: Sale) => void = () => {}, offered: (offer: Offer) => void = () => {}) =>
  live<DayStep>(async (land) => {
    const [owner, lender, ana, liquidator, other] = await accounts(5);
    const tell = (name: string, say: string, { hash }: { hash: string }) =>
      land({ name, say, receipt: { hash, name } });

    const [{ value: scene }] = await Promise.all([
      open(owner, "crash"),
      open(other, "crash"),
      prepare(ana),
      prepare(liquidator, SALE.dollars, 9_500),
      buy(lender, LENT.day),
    ]);
    const { vault, oracle, guarded } = scene;
    const people = { borrower: ana.address, liquidator: liquidator.address, lender: lender.address };
    opened({ vault, oracle, guarded, ...people });
    const lent = lend(lender, [guarded], LENT.day);
    tell("Approval", "The fund approves the borrower, as it did with the vault", await approve(owner, [ana.address]));
    const welcome = await approve(other, [liquidator.address]);
    tell("Liquidator approved", "The fund approves the liquidator, like any other holder", welcome);
    const { value: tokens } = await deposit(ana, scene, DAY.shares);
    await lent;
    const loan = await submit(ana, guarded, [SUPPLY_COLLATERAL, vault, tokens], [BORROW, FUND.usdc, DAY.loan]);
    const worth = (DAY.shares * DAY.before).toLocaleString("en-US");
    tell("Loan", `$${DAY.loan.toLocaleString("en-US")} on shares worth $${worth}`, loan);
    const fall = await stage(owner, "fall");
    tell("Fall", `A share goes from $${DAY.before} to $${DAY.after}, and nobody announced a dividend`, fall);

    const sale = await sell(liquidator, guarded, ana.address, vault);
    tell("Sale", `Anyone can put ${SALE.part}% of the loan up for sale. Blend starts at nothing`, sale);
    await worthIt(scene, sale.value, offered);
    // One transaction: take over the debt, pay it, and keep the collateral.
    const bought = await submit(
      liquidator,
      guarded,
      [FILL_LIQUIDATION, ana.address, 100n],
      [REPAY, FUND.usdc, SALE.dollars],
      [WITHDRAW_COLLATERAL, vault, EVERYTHING],
    );
    tell("Liquidation", "The liquidator pays that part of the loan, and gets vault tokens", bought);
    const redeemed = await withdraw(liquidator, scene);
    tell("Shares", "It brings the tokens to the vault, and leaves with shares of the fund", redeemed);

    // Blend gives back what is too much.
    const paid = await submit(
      ana,
      guarded,
      [REPAY, FUND.usdc, DAY.loan / 2],
      [WITHDRAW_COLLATERAL, vault, EVERYTHING],
    );
    tell("Pay back", "The borrower pays the rest of the loan", paid);
    tell("Withdraw", "And leaves the vault with the shares that were not sold", await withdraw(ana, scene));
    const repaid = await submit(lender, guarded, [WITHDRAW, FUND.usdc, EVERYTHING]);
    tell("Lender", "The lender takes everything out of the pool, with interest", repaid);
  });

type Auction = { bid: Record<string, bigint>; lot: Record<string, bigint>; block: number };

/** Waits until the collateral on offer is worth enough more than the debt. */
async function worthIt({ vault, oracle, guarded }: Scene, sale: Auction, offered: (offer: Offer) => void) {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), account(vault)]);
  const [price, reserve] = await Promise.all([
    patiently(() => read(oracle, "lastprice", [asset])),
    patiently(() => read(guarded, "get_reserve", [account(FUND.usdc)])),
  ]);
  if (Number(price?.price) / UNIT !== DAY.after) throw new Error("SplitProof does not give the lower price.");
  const all = (Number(sale.lot[vault]) / UNIT) * DAY.after;
  const debt = (Number(sale.bid[FUND.usdc]) / UNIT) * (Number(reserve.data.d_rate) / 1e12);
  const of = Math.ceil((debt * (1 + SALE.reward)) / all / SALE.step);
  if (of > 1 / SALE.step) throw new Error("The collateral is not worth the debt.");
  for (let ledger = 0, silent = 0; ledger < of; ) {
    await new Promise((done) => setTimeout(done, 5_000));
    // A server that does not answer now may answer in some seconds, and the sale does not run away.
    const latest = await server.getLatestLedger().catch(() => null);
    if (!latest && ++silent > 60) throw new Error("Stellar testnet does not answer.");
    if (!latest) continue;
    silent = 0;
    ledger = Math.max(0, latest.sequence - sale.block);
    offered({ ledger, of, worth: all * Math.min(1, ledger * SALE.step), debt });
  }
}

/** What everybody has once a liquidation is over, in shares and dollars, read from Stellar. */
export async function ending({ vault, guarded, borrower, liquidator, lender }: Sale) {
  const amount = (contract: string, holder: string) =>
    patiently(async () => Number(await read(contract, "balance", [account(holder)])) / UNIT);
  const has = async (holder: string) => {
    const [shares, tokens, dollars] = await Promise.all(
      [FUND.token, vault, FUND.usdc].map((contract) => amount(contract, holder)),
    );
    return { shares: shares!, tokens: tokens!, dollars: dollars! };
  };
  const inPool = async () => {
    const { liabilities, collateral } = await patiently(() => read(guarded, "get_positions", [account(borrower)]));
    return { debts: Object.keys(liabilities).length, collaterals: Object.keys(collateral).length };
  };
  return {
    borrower: { ...(await has(borrower)), ...(await inPool()) },
    liquidator: await has(liquidator),
    lender: { dollars: await amount(FUND.usdc, lender) },
    vault: { shares: await amount(FUND.token, vault) },
  };
}
export type Ending = Awaited<ReturnType<typeof ending>>;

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
    [Visitor, Visitor, Visitor, Visitor, Visitor]
  >;

const contracts = ({ vault, oracle, guarded, plain }: Scene, borrowers: Contracts["borrowers"]) => ({
  vault,
  oracle,
  guarded,
  ...(plain && { plain }),
  borrowers,
});

/** Ready to hold the fund's shares, with a few dollars for the interest. */
const prepare = (borrower: Visitor, dollars = SPARE, most = 100) =>
  buyOnStellar(borrower, [{ asset: TFUND }, { asset: USDC, amount: `${dollars}`, most: `${most}` }]);

const buy = (lender: Visitor, dollars: number) =>
  buyOnStellar(lender, [{ asset: USDC, amount: `${dollars}`, most: "9500" }]);

async function lend(lender: Visitor, pools: string[], dollars: number) {
  for (const pool of pools) await submit(lender, pool, [SUPPLY, FUND.usdc, dollars]);
}

/** New contracts for this run. The fund approves the vault in the same transaction. */
const open = (owner: Visitor, story: Story): Promise<Sent<Scene>> =>
  stage<Scene>(owner, "open", nativeToScVal(STORIES.indexOf(story), { type: "u32" }));

const approve = (owner: Visitor, borrowers: string[]) =>
  stage(owner, "approve", xdr.ScVal.scvVec(borrowers.map(account)));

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

const list = (address: string) => xdr.ScVal.scvVec([account(address)]);
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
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
