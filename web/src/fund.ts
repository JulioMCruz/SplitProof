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
//   for await (const { name, say, receipt } of fundDay("dividend", plan)) …
//     A day when a share falls 4.75%: "dividend", "crash" or "mismatch". The same loan three ways: with
//     SplitProof, in Blend alone, and with the vault and the usual price. One transaction lowers the value
//     for all of them. The plan says which loans go beside SplitProof's, who waits for whom, and whether
//     the sales go on until everybody is home. Blend's sale takes about a quarter of an hour.
//
//   let where: Contracts;
//   for await (const step of dividend((contracts) => (where = contracts))) …
//     The contracts of the run, as soon as they exist.

import { Address, Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { USDC, buyOnStellar } from "./exchange.ts";
import { createPool, openPool } from "./pool-alone.ts";
import {
  UNIT,
  answer,
  caughtUp,
  create,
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
/** The three ways to take the same loan. In `solo`, the vault has the usual price instead of SplitProof's. */
export type Way = Side | "solo";
export const WAYS = ["plain", "solo", "vault"] as const satisfies readonly Way[];
export type Row = "deposit" | "borrow" | "dividend" | "payback" | "withdraw";
/** `side` is only there on the days with a fall, for the loans without SplitProof. */
export type Receipt = { hash: string; name?: string; side?: Exclude<Way, "vault"> };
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
  /** What the pool said to somebody who tried to liquidate the loan, and the shares that went up for sale. */
  answer?: Answer;
  sale?: number;
  /** New shares that the dividend brought to the loan. In Blend alone, they went to the insurance fund. */
  paid?: number;
  /** What the borrower or the lender has once it is home, in dollars. */
  ends?: number;
  back?: number;
};

/** The contracts and accounts of one run. `usual` is the price that does not wait for a dividend. */
export type Contracts = {
  vault: string;
  oracle: string;
  guarded: string;
  plain?: string;
  solo?: string;
  usual?: string;
  borrowers: Partial<Record<Way, string>>;
  lenders?: Partial<Record<Way, string>>;
};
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

/** How a day goes. With an empty plan, it is SplitProof's loan alone, until the pool has answered. */
export type Plan = {
  /** The loans beside SplitProof's. */
  beside?: readonly Exclude<Way, "vault">[];
  /** Gets the contracts of the run as soon as they are there. */
  opened?: (contracts: Contracts) => void;
  /** Nobody tries to liquidate until this is over. */
  press?: () => Promise<void>;
  /**
   * With it, somebody buys what is for sale and everybody goes home. It gets what is on offer every few
   * seconds, and an error in it ends the run.
   */
  offered?: (way: Way, offer: Offer) => void;
  /**
   * The dividend comes when the sales are over, as it did in 2025: four days after the fall. Without it the
   * dividend comes at once, and only the sale in Blend alone goes on.
   */
  inOrder?: boolean;
};

type Tell = (name: string, say: string, sent: { hash: string }, more?: Partial<DayStep>) => void;
type Loan = {
  pool: string;
  /** What the pool holds for the loan: shares of the fund, or tokens of the vault. */
  collateral: string;
  /** Where the pool reads its prices. */
  oracle: string;
  borrower: Visitor;
  lender: Visitor;
  /** Somebody who has nothing to do with the loan. */
  helper: Visitor;
  tell: Tell;
};

/** The same fall of 4.75%. What it means depends on why the value fell. */
export const fundDay = (story: Case, { beside = [], opened, press, offered, inOrder }: Plan = {}) =>
  live<DayStep>(async (land) => {
    const [owner] = await accounts(1);
    const tellOf = (way: Way): Tell => (name, say, { hash }, more) =>
      land({ name, say, receipt: { hash, name, ...(way !== "vault" && { side: way }) }, ...more });

    const setUp = open(owner, story).then(({ value }) => value);
    const [guarded, ...others] = await Promise.all([
      withSplitProof(owner, setUp, tellOf("vault")),
      ...beside.map(async (way) => ({ way, loan: await OPEN[way](setUp, tellOf(way)) })),
    ]);
    const scene = await setUp;
    const loans = new Map<Way, Loan>([["vault", guarded], ...others.map(({ way, loan }) => [way, loan] as const)]);
    opened?.({ ...contracts(scene, addresses(loans, "borrower")), ...pools(loans), lenders: addresses(loans, "lender") });

    if (story !== "crash") {
      guarded.tell("Announcement", `The fund announces $${DAY.paid} per share`, await stage(owner, "announce"));
    }
    const why = story === "crash" ? ", and nobody announced a dividend" : "";
    const fall = await stage(owner, "fall");
    guarded.tell("Fall", `A share goes from $${DAY.before} to $${DAY.after}${why}`, fall);
    await press?.();

    const strike = async (way: Way, loan: Loan) => {
      const tried = await (way === "vault" ? strikeGuarded(owner, loan) : strikeAlone(loan));
      const sale = tried.value === "went-through" ? await forSale(loan) : undefined;
      const say = `Somebody tries to liquidate: ${WORDS[tried.value]}`;
      loan.tell("Liquidation", say, tried, { answer: tried.value, ...(sale && { sale }) });
    };
    await Promise.all([...loans].map(([way, loan]) => strike(way, loan)));

    /** A liquidator buys what is for sale. The answer is who it was. */
    const buyOut = async (way: Way, loan: Loan) => {
      const { who, welcome } = await another(SALE.dollars, 9_500);
      loan.tell("Liquidator approved", "The fund approves the liquidator, like any other holder", welcome);
      await worthIt(loan, await auction(loan), (offer) => offered!(way, offer));
      const bought = await submit(
        who,
        loan.pool,
        [FILL_LIQUIDATION, loan.borrower.address, 100n],
        [REPAY, FUND.usdc, SALE.dollars],
        [WITHDRAW_COLLATERAL, loan.collateral, EVERYTHING],
      );
      loan.tell("Sold", "The liquidator pays that part of the loan, and gets shares of the borrower", bought);
      return who;
    };
    const leave = async (loan: Loan, who: Visitor) => {
      if (loan.collateral === FUND.token) return;
      loan.tell("Liquidator leaves", "It brings the tokens to the vault, and leaves with shares of the fund", await withdraw(who, scene));
    };

    if (story === "crash") {
      if (!offered) return;
      await Promise.all(
        [...loans].map(async ([way, loan]) => {
          await leave(loan, await buyOut(way, loan));
          await goHome(loan, scene);
          const repaid = await submit(loan.lender, loan.pool, [WITHDRAW, FUND.usdc, EVERYTHING]);
          const back = await caughtUp(() => dollarsOf(loan.lender.address), 1);
          loan.tell("Lender", "The lender takes everything out of the pool, with interest", repaid, { back });
        }),
      );
      return;
    }

    const [plain, solo] = [loans.get("plain"), loans.get("solo")];
    // It takes a quarter of an hour, so without `inOrder` it goes beside the rest.
    const sales = new Map<Way, Promise<Visitor>>();
    for (const { way, loan } of offered ? others : []) {
      if (way === "plain" || inOrder) sales.set(way, buyOut(way, loan));
    }
    const all = Promise.all(sales.values());
    // The error comes out when somebody waits for it below.
    all.catch(() => {});
    if (inOrder) await all;

    const paying = plain && payAlone(plain);
    paying?.catch(() => {});
    const before = await sharesOf(scene.vault);
    const came = await stage(owner, "pay");
    const paid = (await caughtUp(() => sharesOf(scene.vault), before + 1 / UNIT)) - before;
    const some = story === "mismatch" ? "Only a tenth of the new shares arrives" : "The new shares arrive";
    // The vault may hold the shares of two loans.
    guarded.tell("Dividend", some, came, { paid: (paid * DAY.shares) / before });
    if (story === "dividend") {
      const again = await reopen(guarded.helper, scene);
      guarded.tell("New price", "Anyone can open it again: the shares explain the fall", again);
    }
    await strike("vault", guarded);
    await goHome(guarded, scene, story === "mismatch");
    if (solo && sales.has("solo")) {
      await leave(solo, await sales.get("solo")!);
      await goHome(solo, scene, false, paid / (before + paid));
    }
    await paying;
    if (plain && sales.has("plain")) {
      await sales.get("plain");
      await goHome(plain, scene);
    }
  });

/** The loan with SplitProof: the shares go into the vault, and its tokens into the pool. */
async function withSplitProof(owner: Visitor, setUp: Promise<Scene>, tell: Tell): Promise<Loan> {
  const [lender, borrower] = await accounts(2);
  const [scene] = await Promise.all([setUp, prepare(borrower), buy(lender, LENT.day)]);
  const lent = lend(lender, [scene.guarded], LENT.day);
  tell("Approval", "The fund approves the borrower, as it did with the vault", await approve(owner, [borrower.address]));
  const { value: tokens } = await deposit(borrower, scene, DAY.shares);
  await lent;
  const loan = { pool: scene.guarded, collateral: scene.vault, oracle: scene.oracle, borrower, lender, helper: lender, tell };
  await take(loan, tokens);
  return loan;
}

/** The same vault, in a pool with the usual price: the value of a share, times the shares in a token. */
async function withVaultAlone(setUp: Promise<Scene>, tell: Tell): Promise<Loan> {
  const [owner, helper, lender] = await accounts(3);
  const holder = another();
  const ready = buy(lender, LENT.day);
  // The error comes out when somebody waits for it below.
  for (const early of [holder, ready]) early.catch(() => {});
  const scene = await setUp;
  const share = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("tFUND")]);
  const args = [account(scene.feed), account(scene.vault), share];
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const [{ borrower, tokens }, { oracle, pool }] = await Promise.all([
    holder.then(async ({ who, welcome }) => {
      tell("Approval", "The fund approves this borrower too", welcome);
      return { borrower: who, tokens: (await deposit(who, scene, DAY.shares)).value };
    }),
    patiently(() => create(owner, FUND.wasm.demo_vault_price, args, salt)).then(async ({ value: oracle }) => {
      const pool = await createPool(owner, "The vault alone", oracle);
      await openPool(owner, helper, pool, scene.vault, FUND.usdc);
      await ready;
      await lend(lender, [pool], LENT.day);
      return { oracle, pool };
    }),
  ]);
  const loan = { pool, collateral: scene.vault, oracle, borrower, lender, helper, tell };
  await take(loan, tokens);
  return loan;
}

/**
 * The same shares as they are, in a pool that reads the same feed.
 *
 * The stage only opens and approves a pool like this one on the quiet night. So an ordinary account opens
 * it, and the fund approves the borrower and the pool as the borrowers of two other runs that go no
 * further. It gives 500 shares to whoever it approves, so the pool also holds 500 outside of the loan.
 */
async function inBlendAlone(setUp: Promise<Scene>, tell: Tell): Promise<Loan> {
  const [owner, helper, lender, borrower] = await accounts(4);
  // The approvals do not need the pool to be ready, so all of it goes at the same time.
  const ready = prepare(borrower);
  const approved = Promise.all([ready, buy(lender, LENT.day).then(() => open(lender, "crash"))]).then(async () =>
    tell("Approval", "The fund approves the borrower in Blend alone too", await approve(lender, [borrower.address])),
  );
  const fund = ready.then(() => open(borrower, "crash"));
  for (const early of [approved, fund]) early.catch(() => {});
  const { feed } = await setUp;
  const pool = await createPool(owner, "Blend alone", feed);
  await Promise.all([
    openPool(owner, helper, pool, FUND.token, FUND.usdc),
    approved,
    fund.then(async () =>
      tell("Pool approved", "And that pool, because it holds the shares itself", await approve(borrower, [pool])),
    ),
  ]);
  await lend(lender, [pool], LENT.day);
  const loan = { pool, collateral: FUND.token, oracle: feed, borrower, lender, helper, tell };
  await take(loan, DAY.shares);
  return loan;
}
const OPEN = { plain: inBlendAlone, solo: withVaultAlone };

/** Borrow the dollars of the day on so many shares or tokens. */
async function take({ borrower, pool, collateral, tell }: Loan, amount: number | bigint) {
  const requests: Request[] = [[SUPPLY_COLLATERAL, collateral, amount], [BORROW, FUND.usdc, DAY.loan]];
  const worth = (DAY.shares * DAY.before).toLocaleString("en-US");
  const taken = await submit(borrower, pool, ...requests);
  tell("Loan", `$${DAY.loan.toLocaleString("en-US")} on shares worth $${worth}`, taken);
}

/** Another holder of the fund, with 500 shares: the borrower of a run that goes no further. */
async function another(dollars?: number, most?: number) {
  const [who] = await accounts(1);
  // One after the other: an account's transactions have an order.
  await prepare(who, dollars, most);
  await open(who, "crash");
  return { who, welcome: await approve(who, [who.address]) };
}

/** Try to liquidate the loan with SplitProof. The stage asks the pool, so a refusal gets a receipt too. */
async function strikeGuarded(owner: Visitor, { borrower }: Loan): Promise<Sent<Answer>> {
  const args = [account(owner.address), account(borrower.address)];
  const { hash, value } = await patiently(() => send<number>(owner, FUND.stage, "strike", args));
  return { hash, value: answer(value) };
}

/** The same without SplitProof. The stage does not know this pool, so it goes straight to it. */
async function strikeAlone({ helper, pool, borrower, collateral }: Loan): Promise<Sent<Answer>> {
  const { hash } = await sell(helper, pool, borrower.address, collateral);
  return { hash, value: "went-through" };
}

/** The sale of a part of a loan. A server that is behind does not know about it yet. */
const auction = ({ pool, borrower }: Loan): Promise<Auction> =>
  patiently(() => read(pool, "get_auction", [u32(LOAN_SALE), account(borrower.address)]));
const forSale = async (loan: Loan) => Number((await auction(loan)).lot[loan.collateral]) / UNIT;

/**
 * The stage pays its dividends to its own vaults and pools. So in Blend alone another holder of the fund
 * sends the pool the new shares that belong to the ones it still holds for the loan.
 */
async function payAlone({ pool, borrower, tell }: Loan) {
  const { who } = await another();
  // The 500 shares that came with the approval are not part of the loan. They leave first.
  await gulp(who, pool);
  const [{ collateral }, { data }] = await patiently(() =>
    Promise.all([read(pool, "get_positions", [account(borrower.address)]), read(pool, "get_reserve", [account(FUND.token)])]),
  );
  const held = Number((BigInt(collateral[0]) * BigInt(data.b_rate)) / 10n ** 12n) / UNIT;
  const paid = Math.floor(((held * DAY.paid) / DAY.after) * UNIT) / UNIT;
  const args = [account(who.address), account(pool), units(paid)];
  const came = await patiently(() => send(who, FUND.token, "transfer", args));
  tell("Dividend", "The new shares arrive in Blend alone too", came);
  tell("Insurance fund", "The pool gives them to its insurance fund", await gulp(who, pool), { paid });
}

/**
 * The borrower pays what is left of the loan, and takes home everything that was not sold. `part` is how
 * much of what is in the vault came with the dividend.
 */
async function goHome({ pool, collateral, borrower, tell }: Loan, scene: Scene, stay = false, part?: number) {
  // Blend gives back what is too much.
  const paid = await submit(borrower, pool, [REPAY, FUND.usdc, DAY.loan + 1], [WITHDRAW_COLLATERAL, collateral, EVERYTHING]);
  const end = async () => ({ ends: await caughtUp(() => endsWith(borrower.address), 0.9 * CAME_WITH, 1.01 * CAME_WITH) });
  if (collateral === FUND.token) return tell("Pay back", "The borrower pays the rest, and gets the shares that are left", paid, await end());
  tell("Pay back", "The borrower pays the loan back", paid);
  if (stay) return;
  const home = await withdraw(borrower, scene);
  const mine = part && { paid: (Number(home.value) / UNIT) * part };
  tell("Withdraw", "And leaves the vault with the shares, the new ones too", home, { ...(await end()), ...mine });
}

const addresses = (loans: Map<Way, Loan>, who: "borrower" | "lender") =>
  Object.fromEntries([...loans].map(([way, loan]) => [way, loan[who].address])) as Partial<Record<Way, string>>;
const pools = (loans: Map<Way, Loan>) => {
  const [plain, solo] = [loans.get("plain"), loans.get("solo")];
  return { ...(plain && { plain: plain.pool }), ...(solo && { solo: solo.pool, usual: solo.oracle }) };
};

/** Whatever a pool holds beyond its books goes to its insurance fund. Anyone can ask for it. */
const gulp = (who: Visitor, pool: string) =>
  patiently(() => send(who, pool, "gulp", [account(FUND.token)], false));

/** Put a part of a loan up for sale. Blend refuses when the loan is healthy, and then this fails. */
export const sell = (who: Visitor, pool: string, borrower: string, collateral: string) =>
  patiently(() =>
    send<Auction>(
      who,
      pool,
      "new_auction",
      [u32(LOAN_SALE), account(borrower), list(FUND.usdc), list(collateral), u32(SALE.part)],
      false,
    ),
  );

type Auction = { bid: Record<string, bigint>; lot: Record<string, bigint>; block: number };

/** Waits until the collateral on offer is worth enough more than the debt. `value` is what one is worth. */
export async function worthIt(
  { oracle, pool, collateral }: Record<"oracle" | "pool" | "collateral", string>,
  sale: Auction,
  offered: (offer: Offer) => void,
  value = DAY.after,
) {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), account(collateral)]);
  const [price, reserve] = await Promise.all([
    patiently(() => read(oracle, "lastprice", [asset])),
    patiently(() => read(pool, "get_reserve", [account(FUND.usdc)])),
  ]);
  // Everybody who comes into a vault pays a little to the others, so a token can be worth a bit more.
  if (!(Math.abs(Number(price?.price) / UNIT - value) < value / 1_000)) throw new Error("The pool does not see the lower price.");
  const all = (Number(sale.lot[collateral]) / UNIT) * value;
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

/** Dollars that somebody has. */
export const dollarsOf = async (address: string): Promise<number> =>
  Number(await patiently(() => read(FUND.usdc, "balance", [account(address)]))) / UNIT;

/** What a borrower came with, in dollars: its shares, the day before. */
export const CAME_WITH = DAY.shares * DAY.before;
/** What a borrower has after the day of the dividend, in dollars: its shares, and what is left of the loan. */
export async function endsWith(borrower: string, fund = FUND.token): Promise<number> {
  return (await sharesOf(borrower, fund)) * DAY.after + (await dollarsOf(borrower)) - SPARE;
}

export const WORDS: Record<Answer, string> = {
  "went-through": "done, part of the collateral is for sale",
  "no-price": "refused, there is no price",
  "healthy-loan": "refused, the loan is healthy",
  "not-enough-collateral": "refused, not enough collateral",
  "in-liquidation": "refused, it is already for sale",
  other: "refused",
};

/** Shares of a fund that an account or a contract holds. */
export async function sharesOf(address: string, fund = FUND.token): Promise<number> {
  const units: bigint = await patiently(() => read(fund, "balance", [account(address)]));
  return Number(units) / UNIT;
}

const accounts = (count: number) =>
  Promise.all(Array.from({ length: count }, () => patiently(newVisitor))) as Promise<
    [Visitor, Visitor, Visitor, Visitor, Visitor]
  >;

const contracts = ({ vault, oracle, guarded, plain }: Scene, borrowers: Contracts["borrowers"]): Contracts => ({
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
  // The tokens left the pool in the step before, and a server that is behind still says 0.
  const tokens = await caughtUp(() => sharesOf(who.address, vault), 1 / UNIT);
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
