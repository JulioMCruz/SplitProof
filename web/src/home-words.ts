// What the home page shows and says. No page here, so the tests can read it too.

import type { Case, DayStep, Landed, Offer, Receipt, Row, Side, Way } from "./fund.ts";
import { DOING_EARLY, EARLY_STEPS } from "./home-early.ts";
import { DOING_PAUSE, FELL, PAUSE_STEPS } from "./home-pause.ts";
import { DOING_SPLIT, SPLIT_STEPS } from "./home-split.ts";
import type { Night } from "./night.ts";
import type { Answer, Status } from "./stage.ts";

/** What the loans at the top go through: a split where the share count changes first, one where the price does, a
 * stock that crashes, a large dividend, a fund that crashes, or one night of small dividends. The second one and
 * the last two show up once somebody asks for them. */
export type Story = "split" | "early" | "pause" | "dividend" | "crash" | "night";
export const STORIES: readonly Story[] = ["split", "early", "pause", "dividend", "crash", "night"];
/** The three with a stock, in two pools. */
export type StockStory = Extract<Story, "split" | "early" | "pause">;
export const isStock = (story: Story): story is StockStory => story === "split" || story === "early" || story === "pause";
/** What the pool without SplitProof goes by. All of them run Blend's own contract. */
export const WITHOUT: Record<Story, string> = {
  split: "Latest price × shares",
  early: "Latest price × shares",
  pause: "With a 20% pause",
  dividend: "Blend alone",
  crash: "Blend alone",
  night: "Blend alone",
};
/** The steps over the loans. */
export const STEPS = {
  dividend: ["borrow", "fall", "sell", "dividend", "compare"],
  crash: ["borrow", "fall", "sell", "compare"],
  split: SPLIT_STEPS,
  early: EARLY_STEPS,
  pause: PAUSE_STEPS,
  night: ["borrow", "dividend", "payback", "compare"],
} as const;
export type Step = (typeof STEPS)[Story][number];
export const STEP: Record<Step, string> = {
  borrow: "Borrow",
  fall: "Fall",
  sell: "You sell",
  dividend: "Dividend",
  payback: "Pay back",
  compare: "Compare",
  split: "Split",
  ask: "You ask",
  price: "New price",
  low: "Falls more",
};
/** The rows of the receipts, in the order they happen. */
export const ROWS: readonly Row[] = ["deposit", "borrow", "dividend", "payback", "withdraw"];

/** The same loan in both pools, over one night. */
export type Run = {
  date: string;
  /** Shares each side put in, and shares that came back. */
  deposited: number;
  returned: Record<Side, number>;
  receipts: Partial<Record<Row, Partial<Record<Side, Receipt[]>>>>;
};

/** A live run before its first step. */
export const fresh = (date: string, deposited: number): Run => ({
  date,
  deposited,
  returned: { plain: deposited, vault: deposited },
  receipts: {},
});

/** The run with one more receipt. */
export function land(run: Run, { row, side, receipt, shares }: Landed): Run {
  const cells = run.receipts[row];
  return {
    ...run,
    returned: shares === undefined ? run.returned : { ...run.returned, [side]: shares },
    receipts: { ...run.receipts, [row]: { ...cells, [side]: [...(cells?.[side] ?? []), receipt] } },
  };
}

/** How far a live run is. A step counts once both loans took it. */
export function reached({ receipts }: Run): Step | null {
  const both = (row: Row) => Boolean(receipts[row]?.plain && receipts[row]?.vault);
  if (both("withdraw")) return "payback";
  if (both("dividend")) return "dividend";
  return both("borrow") ? "borrow" : null;
}

export const ROW: Record<Row, string> = {
  deposit: "Deposit",
  borrow: "Borrow",
  dividend: "Dividend",
  payback: "Pay back",
  withdraw: "Withdraw",
};

export const count = (shares: number, digits = 2) =>
  shares.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const day = (date: string, year = true) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
    ...(year && { year: "numeric" }),
  });
export const short = (hash: string) => `${hash.slice(0, 4)}…${hash.slice(-4)}`;

/** What the borrower keeps by using the vault. */
export const kept = ({ returned }: Run) => returned.vault - returned.plain;

/** The number under each loan at one step, and what it counts. */
export function tally(side: Side, step: Step | null, run: Run): { number: string; unit: string } {
  const home = step === "payback" || step === "compare";
  const paid = step !== null && step !== "borrow";
  const shares = paid ? run.returned[side] : run.deposited;
  let unit = "shares to start with";
  if (step) unit = side === "vault" ? "shares in the vault" : "shares in the pool";
  if (home) unit = "shares come back";
  return { number: count(shares), unit };
}

/** What 1,000,000 shares of BENJI paid in the 365 days to December 27, 2026. A test adds them up. */
export const YEAR = "36,785";

/** One sentence for the step on screen. */
export function sentence(step: Step | null, run: Run): string {
  const extra = count(kept(run));
  switch (step) {
    default:
      return "The same shares go into both.";
    case "borrow":
      return "Both borrow $5,000 in test dollars.";
    case "dividend":
      return `The fund pays ${extra} new shares.`;
    case "payback":
      return "Both loans are paid back.";
    case "compare":
      return `You keep ${extra} more shares. That is one night. A year of BENJI paid ${YEAR}.`;
  }
}

/** What is going on while the next step is on its way. */
export const DOING: Partial<Record<Step, string>> = {
  borrow: "Opening two pools and the same $5,000 loan in each…",
  dividend: "The fund pays one night of dividends…",
  payback: "Paying both loans back and taking the shares home…",
  compare: "Counting what came back…",
};

/** What the drawing shows, for whoever cannot see it. */
export function drawing(side: Side, step: Step | null): string {
  const paid = step !== null && step !== "borrow";
  if (side === "plain") {
    return paid
      ? "Your shares are in the Blend pool. The dividend's new shares fell out of the loan, into the pool's insurance fund."
      : "Your shares are in the Blend pool. Its insurance fund got nothing yet.";
  }
  return paid
    ? "Your shares are in the SplitProof vault, between you and the Blend pool. The dividend's new shares are in there with them."
    : "Your shares are in the SplitProof vault, between you and the Blend pool.";
}

/** What happened to one of the three loans on a day when a share falls. */
export type Fate = {
  /** What the pool said every time somebody tried to liquidate. */
  answers: readonly Answer[];
  /** Shares that went up for sale, and new shares that the dividend brought. */
  sale?: number;
  paid?: number;
  /** In dollars, once they are home: what the borrower has, and what the lender got back. */
  ends?: number;
  back?: number;
};
/** The same loan three ways, on one day when a share falls. */
export type Fall = { date: string; ways: Record<Way, Fate>; receipts: Receipt[] };

/** What each borrower came with and borrowed, and what each lender lent, in dollars. */
export const LOANS = { shares: 500, came: 11_990, loan: 10_000, lent: 10_700 };
/** A share before the fall, after it, and its dividend. The dividend in new shares, for 500. */
export const SHARE = { before: 23.98, after: 22.84, paid: 1.143, extra: 25.02 };

/** A live day before its first step. */
export const freshDay = (date: string): Fall => ({
  date,
  ways: { plain: { answers: [] }, solo: { answers: [] }, vault: { answers: [] } },
  receipts: [],
});

/** The day with one more step. */
export function goOn(day: Fall, { receipt, answer, sale, paid, ends, back }: Omit<DayStep, "name" | "say">): Fall {
  const way = receipt.side ?? "vault";
  const { answers, ...fate } = day.ways[way];
  const found = Object.fromEntries(Object.entries({ sale, paid, ends, back }).filter(([, one]) => one !== undefined));
  const next: Fate = { ...fate, ...found, answers: answer ? [...answers, answer] : answers };
  return { ...day, receipts: [...day.receipts, receipt], ways: { ...day.ways, [way]: next } };
}

const WAYS: readonly Way[] = ["plain", "solo", "vault"];
/** How far a live day is. A step counts once all three loans took it, and the last one is the end of the run. */
export function reachedDay({ receipts, ways }: Fall): Step | null {
  const has = (what: string) => receipts.some(({ name, side }) => !side && name === what);
  if (has("Withdraw") || has("Dividend")) return "dividend";
  if (WAYS.every((way) => ways[way].answers.length)) return "sell";
  if (has("Fall")) return "fall";
  return WAYS.every((way) => receipts.some(({ name, side = "vault" }) => side === way && name === "Loan")) ? "borrow" : null;
}

const dollars = (amount: number) => `$${count(amount)}`;
const cents = (amount: number) => Math.round(amount * 100);
/** What the borrower has more at the end one way than another, as the two amounts on screen subtract. */
export const saved = ({ ways }: Pick<Fall, "ways">, way: Way = "vault", than: Way = "plain") =>
  (cents(ways[way].ends!) - cents(ways[than].ends!)) / 100;

/** What is under a loan: a number or a word, what it is, and why. */
export type Card = {
  number: string;
  unit: string;
  why: string;
  drawing: string;
  /** The dividend arrived, only half of it stayed with the loan, and shares went up for sale. */
  paid: boolean;
  half: boolean;
  sold: boolean;
  /** The number is what an account has at the end. */
  final: boolean;
  /** With a stock, what it is worth and the loan on it, in dollars, and how much one square of the drawing is. */
  cover?: { stock: number; loan: number; square: number; name?: string; forSale?: boolean };
};

/** The two days when a share of the fund falls. */
export type FallStory = Extract<Story, "dividend" | "crash">;
/** What the last step of a live run has to add: what is on offer right now, and the day that went on to the end. */
type Still = { offer?: Pick<Offer, "ledger" | "of">; recorded: Fall };
/** Whether somebody bought what was for sale in one of the pools. */
const bought = (way: Way, { receipts }: Fall) => receipts.some(({ name, side = "vault" }) => name === "Sold" && side === way);

/** One loan at one step of a day with a fall. */
export function card(way: Way, step: Step | null, story: FallStory, day: Fall, still?: Still): Card {
  const { answers, sale, paid, ends, back } = day.ways[way];
  const crash = story === "crash";
  const late = step === "dividend" || step === "compare";
  const sold = Boolean(sale) && (late || step === "sell");
  const arrived = !crash && late && (paid !== undefined || way === "solo");
  const from = `left, from $${count(LOANS.came, 0)}`;
  const more = { why: WHY[story][way], drawing: drawingDay(way, sold, arrived), paid: arrived, half: arrived && way !== "vault" && !(paid! > 20), sold, final: false };
  const offer = `${count(sale ?? 0)} of ${LOANS.shares} shares`;
  switch (step) {
    default:
      return { number: dollars(LOANS.came), unit: step ? `of shares, and a loan of $${count(LOANS.loan, 0)}` : "of shares to start with", ...more, why: "" };
    case "fall":
      return { number: dollars(SHARE.after), unit: `a share, down from ${dollars(SHARE.before)}`, ...more, why: "" };
    case "sell":
    case "dividend":
      if (sold && still?.offer) return { number: "Still selling", unit: `its sale ends in about ${left(still.offer)}`, ...more };
      if (sold) return { number: bought(way, day) ? "Sold" : "For sale", unit: offer, ...more };
      if (step === "sell") return { number: "Refused", unit: "No price until the dividend is here", ...more };
      return { number: answers.length > 1 ? "Refused" : "Safe", unit: answers.length > 1 ? "The loan is healthy" : "The dividend is here", ...more };
    case "compare": {
      const { ends: came, back: got } = still?.recorded.ways[way] ?? {};
      // Another run is minutes older or younger, so its interest differs by some cents.
      const mine = still && { why: `Your run. The recorded one ended with ${dollars((crash ? got : came) ?? 0)}` };
      if (crash && back !== undefined) return { number: dollars(back), unit: `back to the lender, of $${count(LOANS.lent, 0)}`, ...more, ...mine, final: true };
      if (!crash && ends !== undefined) return { number: dollars(ends), unit: from, ...more, ...mine, final: true };
      const why = crash ? `In the recorded run, the lender got ${dollars(got ?? 0)}` : `The recorded run ended with ${dollars(came ?? 0)}`;
      const end = { ...more, ...(still && { why }) };
      if (still?.offer) return { number: "Still selling", unit: `its sale ends in about ${left(still.offer)}`, ...end };
      return { number: "For sale", unit: offer, ...end };
    }
  }
}

/** How long until a sale is worth it for whoever buys. One ledger takes about 5 seconds. */
const left = ({ ledger, of }: Pick<Offer, "ledger" | "of">) => `${Math.max(1, Math.ceil(((of - ledger) * 5) / 60))} min`;

const WHY: Record<FallStory, Record<Way, string>> = {
  dividend: {
    plain: "Shares are sold, and the pool's insurance fund gets the dividend",
    solo: "The price does not wait for the dividend, so shares are sold too",
    vault: "No price until the dividend is here, so nothing is sold",
  },
  crash: {
    plain: "The price falls, and the sale starts at once",
    solo: "The price falls, and the sale starts at once",
    vault: "Nobody announced a dividend, so the sale starts at once too",
  },
};

/** What the drawing shows on a day with a fall, for whoever cannot see it. */
function drawingDay(way: Way, sold: boolean, paid: boolean): string {
  const where = way === "plain" ? "Your shares are in the Blend pool." : "Your shares are in a vault, between you and the Blend pool.";
  const sale = sold ? " More than half of them are for sale." : "";
  if (!paid) return where + sale;
  const to = {
    plain: " The dividend's new shares went to the pool's insurance fund.",
    solo: " The dividend's new shares are in there, and a part of them goes with the shares that are sold.",
    vault: " The dividend's new shares are in there with them.",
  };
  return where + sale + to[way];
}

/** One sentence for the step on screen. */
export function sentenceDay(story: FallStory, step: Step | null, day: Fall): string {
  const crash = story === "crash";
  switch (step) {
    case "borrow":
      return `The same loan three ways: $${count(LOANS.loan, 0)} on ${LOANS.shares} shares of a fund.`;
    case "fall":
      return crash ? "A share falls 4.75%, and nobody announced a dividend." : "A share falls 4.75%, by its dividend.";
    case "sell":
      return crash ? "Somebody sells all three loans. That protects the lenders." : "Somebody tries to sell all three healthy loans.";
    case "dividend":
      return "The dividend arrives, in new shares.";
    case "compare":
      if (crash) {
        return day.ways.vault.back === undefined
          ? "In a real crash, SplitProof does not get in the way. All three loans go up for sale at once."
          : "In a real crash, all three pools sell, and every lender is paid in full.";
      }
      if (day.ways.plain.ends === undefined) return "SplitProof kept your loan. Blend alone is still selling its shares.";
      if (day.ways.solo.ends === undefined) return `SplitProof leaves ${dollars(saved(day))} more than Blend alone.`;
      return `SplitProof leaves ${dollars(saved(day))} more: ${dollars(saved(day, "solo"))} from the vault, ${dollars(saved(day, "vault", "solo"))} from the right price.`;
    default:
      return "The same shares go into all three.";
  }
}

/** What is going on while the next step of a day with a fall is on its way. */
export const DOING_DAY: Partial<Record<Step, string>> = {
  borrow: "Opening three pools, with the same $10,000 loan in each…",
  fall: "The value of a share falls for all three…",
  sell: "Selling all three loans…",
  dividend: "The dividend is on its way…",
  compare: "Paying the loan back and taking the shares home…",
};
/** What the page says in a run of the whole day while both sales go on, before the dividend. */
export const SELLING = "The sales go on until somebody buys. The dividend comes after them, as it did in 2025.";
/** While the run waits for the visitor: what is going on, and what the button does. */
const FALLEN = { say: "You are the liquidator. A share just fell from $23.98 to $22.84.", button: "Sell all three loans" };
export const YOURS: Partial<Record<Story, { say: string; button: string }>> = {
  dividend: FALLEN,
  crash: FALLEN,
  pause: { say: `You are the liquidator. IBM just fell ${FELL}%, and there was no split.`, button: "Sell both loans" },
  split: { say: "Your turn. For now, a token counts as 8 shares at the old price.", button: "Ask for $20,000 more" },
  early: { say: "You are the liquidator. For now, a token counts as one share at the new price.", button: "Sell both loans" },
};
/** The button that starts a run, before the visitor's first one. */
export const START: Record<Story, string> = {
  split: "Try the $20,000 loan",
  early: "Try to sell the loan",
  pause: "Try to sell the loan",
  dividend: "Try to sell the loan",
  crash: "Try to sell the loan",
  night: "Pay the dividend",
};
/** The other two tests, for whoever has just done one. */
export const NEXT: Partial<Record<Story, { story: Story; button: string }>> = {
  split: { story: "pause", button: "Now try a real crash" },
  early: { story: "pause", button: "Now try a real crash" },
  pause: { story: "dividend", button: "Now try a dividend" },
};
/** What the page says while the next step of a run is on its way. */
export const doing = (story: Story, next: Step): string =>
  (({ night: DOING, split: DOING_SPLIT, early: DOING_EARLY, pause: DOING_PAUSE, dividend: DOING_DAY, crash: DOING_DAY })[story] as Partial<Record<Step, string>>)[next]!;

/** The rows of the receipts of a day with a fall: what each one is, and the names that go in it. */
const ROWS_DAY: readonly [title: string, names: readonly string[]][] = [
  ["Approval", ["Approval", "Pool approved"]],
  ["Borrow", ["Loan", "Announcement"]],
  ["Fall", ["Fall"]],
  ["Somebody tries to sell the loan", ["Auction started", "Refused"]],
  ["Dividend", ["Dividend", "Insurance fund", "New price"]],
  ["A liquidator buys", ["Liquidator approved", "Sold", "Liquidator leaves"]],
  ["The way home", ["Pay back", "Withdraw", "Lender"]],
];
export type Line = { title: string } & Record<Side, Receipt[]> & { solo?: Receipt[] };

/** The receipts of a day with a fall as a table. Each try to sell a loan says how it ended. */
export function linesDay({ receipts, ways }: Fall): (Line & { solo: Receipt[] })[] {
  const [plain, solo, vault] = WAYS.map((way) => named(receipts, way, ways[way].answers)) as [Receipt[], Receipt[], Receipt[]];
  const pick = (from: Receipt[], names: readonly string[]) =>
    names.flatMap((name) => from.filter((one) => one.name === name || one.name?.startsWith(`${name},`)));
  // One transaction lowers the value for all three, and the dividend of a vault is for everybody in it.
  const shared = (title: string, mine: Receipt[]) => (title === "Fall" ? vault : mine);
  // On the whole day, as in 2025, the sales are over before the dividend comes.
  const at = (what: string) => receipts.findIndex(({ name }) => name === what);
  const rows = at("Sold") >= 0 && at("Sold") < at("Dividend") ? [...ROWS_DAY.slice(0, 4), ROWS_DAY[5]!, ROWS_DAY[4]!, ROWS_DAY[6]!] : ROWS_DAY;
  return rows.map(([title, names]) => ({
    title,
    plain: pick(shared(title, plain), names),
    solo: title === "Dividend" ? pick(vault, ["Dividend"]) : pick(shared(title, solo), names),
    vault: pick(vault, names),
  })).filter(({ plain, solo, vault }) => plain.length + solo.length + vault.length > 0);
}
/** The receipts of one night as the same table. */
export const lines = ({ receipts }: Run): Line[] =>
  ROWS.map((row) => ({ title: ROW[row], plain: receipts[row]?.plain ?? [], vault: receipts[row]?.vault ?? [] }));

/** Both loans at one step of the quiet night. */
export function cardNight(side: Side, step: Step | null, run: Run): Card {
  const paid = step !== null && step !== "borrow";
  return { ...tally(side, step, run), why: "", drawing: drawing(side, step), paid, half: false, sold: false, final: step === "compare" };
}

/** The visitor's part of a live day is over. In Blend, the sales go on for a quarter of an hour. A `whole` day
 * is over when everybody is home. */
export const over = (story: FallStory, { ways }: Fall, whole = false): boolean => {
  if (story === "crash") return WAYS.every((way) => ways[way].answers.length > 0);
  return whole ? WAYS.every((way) => ways[way].ends !== undefined) : ways.vault.ends !== undefined;
};

/** What the borrower has more with SplitProof than in Blend alone, once the numbers show it. */
export function more(step: Step | null, run: Run | Fall): string {
  if ("ways" in run) return step === "compare" && run.ways.plain.ends !== undefined ? `+${dollars(saved(run))}` : "";
  return step !== null && step !== "borrow" ? `+${count(kept(run))}` : "";
}

/** Under the receipts. */
export const NOTE: Record<Story, string> = {
  dividend:
    "One transaction lowers the value for all three. Blend's sale starts at nothing, and the liquidator waits until it is worth it.",
  crash:
    "One transaction lowers the value for all three. Blend's sale starts at nothing, and the liquidator waits until it is worth it.",
  split: "Both pools answer in the same transaction. Both run Blend's own contract, and one reads the latest price times the latest share count.",
  early: "Both pools answer in the same transaction. Both run Blend's own contract, and one reads the latest price times the latest share count.",
  pause: "Both pools answer in the same transaction. Both run Blend's own contract, and one reads a price that stops after a jump of 20%.",
  night: "The fund approves everybody in one transaction, and pays both loans in another.",
};

/** Under a final number: what the account behind it has on Stellar right now. */
export function checkWords(found: Found | null | undefined): string {
  if (found === undefined) return "Reading the account from Stellar…";
  if (!found) return "Stellar did not answer. See the account";
  return found.right ? "✓ On Stellar right now" : `✗ On Stellar now: ${found.found}`;
}

/** How the day ended when the numbers did not match, and why. */
export const MISMATCH =
  "Only a tenth of the new shares arrived, and that does not explain the fall. SplitProof gives no price, and the borrower can still pay back.";

/** What each pool has to say in each case, every time somebody tries to liquidate the loan. */
export const ANSWERS: Record<Case, Partial<Record<Way, readonly Answer[]>>> = {
  dividend: { plain: ["went-through"], solo: ["went-through"], vault: ["no-price", "healthy-loan"] },
  crash: { plain: ["went-through"], solo: ["went-through"], vault: ["went-through"] },
  mismatch: { vault: ["no-price", "no-price"] },
};

/** What a try to liquidate is called, by what the pool said. Blend sells in an auction, which takes a while. */
const TRIED: Partial<Record<Answer, string>> = {
  "went-through": "Auction started",
  "no-price": "Refused, no price",
  "healthy-loan": "Refused, the loan is healthy",
};

/** The receipts of one side of a day, and what the pool said each time somebody tried to liquidate. */
export function named(receipts: readonly Receipt[], side: Way, answers: readonly Answer[] = []): Receipt[] {
  const said = [...answers];
  const mine = receipts.filter((receipt) => (receipt.side ?? "vault") === side);
  return mine.map(({ hash, name }) => {
    if (name !== "Liquidation") return { hash, ...(name && { name }) };
    return { hash, name: TRIED[said.shift()!] ?? "Refused" };
  });
}

/** A night is only the last one for a day. After that it goes by its date. */
export function nightWords({ paid, date, amount, payments }: Omit<Night, "rate" | "to">, now: number) {
  const last = now - paid < 24 * 3_600_000 && now >= paid;
  return {
    when: last ? "Last night on Stellar" : "BENJI's dividend on Stellar",
    amount: `${count(Math.floor(amount), 0)} BENJI`,
    who: `in ${count(payments, 0)} payments on ${day(date, false)}`,
  };
}

/** The results that anyone can read again from Stellar testnet, as `index.html` gives them. */
export const RESULTS = {
  "asks-plain": "Lent $20,000",
  "asks-vault": "Refused, no price",
  "again-plain": "Refused, not enough stock",
  "again-vault": "Lent $500",
  "offer-plain": "Auction started",
  "offer-vault": "Refused, no price",
  "falls-plain": "Refused, no price",
  "falls-vault": "Auction started",
  "split-plain": "$16,807, plus interest",
  "split-vault": "$0.00",
  "early-plain": "For sale",
  "early-vault": "Not for sale",
  "pause-plain": "$1,900, plus interest",
  "pause-vault": "$0.00",
  "ends-plain": "$11,306.73",
  "ends-vault": "$11,992.13",
  "ends-solo": "$11,571.62",
  "night-plain": "1,000,000.00",
  "night-vault": "1,000,113.30",
  "fund-plain": "113.30",
  "fund-vault": "0.00",
  "sale-plain": "281.74 shares for sale",
  "sale-vault": "Nothing for sale",
  "crash-plain": "$10,700.04",
  "crash-vault": "$10,700.04",
  "code-plain": "7 of 7",
  "code-vault": "7 of 7",
} as const;
export type Result = keyof typeof RESULTS;
/** What a pool answered is in a receipt. The other results are what a pool or an account has right now. */
export const isAnswer = (one: Result) => /^(asks|again|offer|falls)-/.test(one);
export type Found = { right: boolean; found: string };

/** What the page says once every result was read, or could not be. */
export function checked(found: readonly (Found | null)[]): string {
  const right = found.filter((one) => one?.right).length;
  const silent = found.filter((one) => !one).length;
  const all = found.length;
  if (silent) return `${right} of ${all} match. Stellar did not answer for ${silent}.`;
  if (right < all) return `${right} of ${all} match. The others changed since the run was recorded.`;
  return `All ${all} match what Stellar has right now. The loans that are still open grow with their interest.`;
}

/** A loan as a percentage of its shares, a real fall on the day of a dividend, and the dollars of debt that
 * $1,000,000 of shares then do not cover. A test in contracts/oracle/tests/dividend.rs writes them down. */
export type Size = Record<"loan" | "fall" | "alone" | "with" | "never", number>;
export function sizeWords({ loan, fall, alone, with: guarded, never }: Size) {
  const [left, kept, late] = [alone, guarded, never].map((amount) => `$${count(amount, 0)}`) as [string, string, string];
  const say = never
    ? `If the dividend never arrives, SplitProof waits a week for it, and leaves ${late} uncovered.`
    : `A loan of ${loan}% stays covered through a real fall of ${fall}%, even if the dividend never arrives.`;
  return { alone: left, guarded: kept, say };
}
/** What a loan of this size is, on one token. */
export const loanFor = (value: number | null, loan: number) => (value === null ? "None for now" : dollars((value * loan) / 100));

/** One token: what a share is worth, how many it stands for, and what SplitProof tells a pool. */
export function tokenWords(shares: number, dollars: number | null): [share: string, shares: string, token: string] {
  const many = shares.toLocaleString("en-US", { maximumFractionDigits: 6 });
  // Around a split, no price is the right answer.
  if (dollars === null) return ["Waiting", many, "No price for now"];
  return [`$${count(dollars / shares)}`, many, `$${count(dollars)}`];
}

/** What Stellar's main network says about the real tokens: how many any contract can hold, how many are in one
 * today and in how many balances, whether Blend's own pool there may hold the SanDisk token and BENJI, and
 * whether it runs the same code as the pools of this page. */
export type Mainnet = Record<"open" | "held" | "balances" | "ledger", number> & Record<"stock" | "fund" | "sameCode", boolean>;
export function mainnetWords({ open, held, balances, stock, fund, sameCode, ledger }: Mainnet, of: number) {
  const code = sameCode ? "the same code as the pools of this page" : "another version of the code than the pools of this page";
  return {
    open: `${open} of ${of}`,
    held: `${held} are in a contract today, in ${balances} balances.`,
    stock: stock ? "Yes" : "No",
    fund: fund ? "Yes" : "Not yet",
    say: `Read from Stellar's main network just now, at ledger ${count(ledger, 0)}. Blend's pool runs ${code}.`,
  };
}

/** In the table: whether any contract, a pool among them, can hold the real token without asking. */
export const holdWords = (open: boolean) => (open ? "Yes" : "With approval");
export const HOLD_NOW = "Who can hold a token was read from Stellar's main network just now.";

/** Whether a token has a price right now, or what it waits for. */
export type State = "ready" | "split" | "price" | "guardian" | "unlisted";
export function stateOf(time: number | null, status: Status | "unlisted"): State {
  if (time !== null) return "ready";
  if (status === "unlisted") return status;
  if (status === "open" || status === "waiting" || status === "no-price" || status === "stale-count") return "price";
  return status === "closing" || status === "ready" || status === "old-price" ? "split" : "guardian";
}
/** In the table. `time` is when its price is from. */
export function stateWords(state: State, time: number | null, now: number): string {
  if (state === "ready") return `Priced ${ago(time!, now)} ago`;
  return { price: "Waits for a price", split: "Closed around a split", guardian: "Needs its guardian", unlisted: "Not listed, no price so far" }[state];
}
/** Over the table, once all of them have answered. */
export function statesWords(states: readonly State[]): string {
  const many = (one: State) => states.filter((state) => state === one).length;
  const [price, split, guardian, unlisted] = [many("price"), many("split"), many("guardian"), many("unlisted")];
  const s = (count: number) => (count > 1 ? "" : "s");
  const rest = [
    price && `${price} wait${s(price)} for a price`,
    split && `${split} closed around a split`,
    guardian && `${guardian} need${s(guardian)} the guardian`,
    unlisted && `${unlisted} not listed yet`,
  ];
  return [`${many("ready")} of ${states.length} have a price now`, ...rest.filter(Boolean)].join(", ");
}

/** The three steps of the loan on a stock once they are done, from what each one says. */
export function loanStep(index: number, say: string): [title: string, detail: string] {
  const amount = /\$[\d,.]*\d/.exec(say)?.[0] ?? "";
  if (index === 0) return [`Borrowed ${amount}`, "One SanDisk token went in"];
  if (index === 1) return [`Refused ${amount} more`, "The token does not cover it"];
  return ["Paid back", "The token came home"];
}

/** When the prices on screen are from. They reach testnet once an hour. */
export const todayFrom = (time: number, now: number) =>
  `Read from Stellar testnet right now. The latest price is from ${ago(time, now)} ago.`;
/** The numbers the page opens with have a date. When testnet does not answer, they stay, and it says so. */
export const TODAY_FAILED = "Stellar testnet did not answer just now, so these are the numbers of December 28, 2026.";
export const NO_ANSWER = "No answer";
export const POOL_NOW = "At the price on Stellar testnet right now.";
export const POOL_FAILED = "Stellar testnet did not answer just now. This is at the price of December 28, 2026.";
function ago(time: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 1) return "less than a minute";
  return minutes < 120 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : `${Math.round(minutes / 60)} hours`;
}
