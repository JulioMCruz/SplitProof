// What the home page shows and says. No page here, so the tests can read it too.

import type { Case, DayStep, Landed, Receipt, Row, Side } from "./fund.ts";
import type { Night } from "./night.ts";
import type { Answer } from "./stage.ts";
import type { VaultAlone } from "./vault-alone.ts";

/** What the two loans at the top go through: a large dividend, or one night of small ones. */
export type Story = "large" | "night";
/** The four steps under the two loans. */
export const STEPS = {
  large: ["borrow", "fall", "dividend", "compare"],
  night: ["borrow", "dividend", "payback", "compare"],
} as const;
export type Step = (typeof STEPS)[Story][number];
export const STEP: Record<Step, string> = {
  borrow: "Borrow",
  fall: "Fall",
  dividend: "Dividend",
  payback: "Pay back",
  compare: "Compare",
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
const onDay = (date: string) => day(date, false);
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

/** The day of a large dividend: what every borrower came with, and what each side has at the end. */
export type Large = {
  date: string;
  /** In dollars: the shares the day before, and the loan. */
  came: number;
  loan: number;
  /** Shares that Blend alone put up for sale, and new shares that the dividend brought. */
  sale: number;
  paid: number;
  /** In dollars. A live run has none: it stops while Blend alone is still selling. */
  ends: Partial<Record<Side, number>>;
  receipts: Receipt[];
  /** What each pool said every time somebody tried to liquidate. */
  answers: Record<Side, readonly Answer[]>;
};

/** A live day before its first step. */
export const freshDay = (date: string, { came, loan }: Large): Large => ({
  date,
  came,
  loan,
  sale: 0,
  paid: 0,
  ends: {},
  receipts: [],
  answers: { plain: [], vault: [] },
});

/** The day with one more step. */
export function goOn(day: Large, { receipt, shares, answer }: Omit<DayStep, "name" | "say">): Large {
  const next = { ...day, receipts: [...day.receipts, receipt] };
  const side = receipt.side ?? "vault";
  if (answer) next.answers = { ...day.answers, [side]: [...day.answers[side], answer] };
  if (shares !== undefined) next[answer ? "sale" : "paid"] = shares;
  return next;
}

/** How far a live day is. A step counts once both loans took it, and the last one is the end of the run. */
export function reachedDay({ receipts }: Large): Step | null {
  const both = (plain: string, vault = plain) =>
    receipts.some(({ name, side }) => side && name === plain) &&
    receipts.some(({ name, side }) => !side && name === vault);
  if (both("Insurance fund", "Dividend")) return "dividend";
  if (both("Liquidation")) return "fall";
  return both("Loan") ? "borrow" : null;
}

const dollars = (amount: number) => `$${count(amount)}`;
const cents = (amount: number) => Math.round(amount * 100);
/** What the borrower has more at the end by using the vault, in dollars, as the two amounts on screen subtract. */
export const saved = ({ ends }: Pick<Large, "ends">) => (cents(ends.vault!) - cents(ends.plain!)) / 100;

/** The number under each loan at one step of the large dividend, and what it counts. */
export function tallyDay(side: Side, step: Step | null, day: Large): { number: string; unit: string } {
  const plain = side === "plain";
  switch (step) {
    case "fall":
      return plain
        ? { number: count(day.sale), unit: "of your 500 shares are up for sale" }
        : { number: "0.00", unit: "shares for sale. The pool waits" };
    case "dividend":
      return plain
        ? { number: "0.00", unit: `new shares for you, of ${count(day.paid)}` }
        : { number: count(day.paid), unit: "new shares for you, all of them" };
    case "compare":
      if (day.ends[side] !== undefined) return { number: dollars(day.ends[side]), unit: `left, from $${count(day.came, 0)}` };
      return plain
        ? { number: count(day.sale), unit: "of your 500 shares are still up for sale" }
        : { number: count(day.paid), unit: "new shares came home with your 500" };
    default:
      return { number: dollars(day.came), unit: step ? `of shares, and a loan of $${count(day.loan, 0)}` : "of shares to start with" };
  }
}

/** The same loan with the vault and the usual price. It has no live run, because its sale has to end first. */
export type Solo = Pick<VaultAlone, "date" | "sale" | "paid" | "kept" | "ends">;
export function viewSolo(step: Step | null, live: boolean, solo: Solo, day: Large) {
  const sold = live || step === "fall" || step === "dividend" || step === "compare";
  const paid = sold && step !== "fall";
  const start = tallyDay("vault", step === "borrow" ? step : null, day);
  let { number, unit } = start;
  if (step === "fall") [number, unit] = [count(solo.sale), "of your 500 shares are up for sale"];
  if (step === "dividend") [number, unit] = [count(solo.kept), `new shares for you, of ${count(solo.paid)}`];
  if (step === "compare") [number, unit] = [dollars(solo.ends), `left, from $${count(day.came, 0)}`];
  if (live) [number, unit] = [dollars(solo.ends), "left, in a recorded run"];
  let why = step === "compare" ? "The price does not wait for the dividend, so shares are sold too" : "";
  if (live) why = `Not part of your run. It was recorded on ${onDay(solo.date)}`;
  let drawing = "Your shares are in a vault, between you and the Blend pool.";
  if (sold) drawing += " More than half of them are for sale.";
  if (paid) drawing += " The dividend's new shares are in there, and a part of them goes with the shares that are sold.";
  return { number, unit, why, drawing, sold, paid: live || paid };
}

/** Why each side ended with what it has. In a live run: how the recorded day ended, because the live one stops
 * while Blend alone is still selling. */
export function whyDay(side: Side, step: Step | null, live: boolean, recorded: Large): string {
  const plain = side === "plain";
  if (live) return `The recorded day ended at ${dollars(recorded.ends[side]!)}${plain ? "" : `, +${dollars(saved(recorded))}`}`;
  if (step !== "compare") return "";
  return plain
    ? "Shares are sold, and the pool's insurance fund gets the dividend"
    : "No price until the dividend is here, so nothing is sold";
}

/** One sentence for the step on screen. */
export function sentenceDay(step: Step | null, day: Large): string {
  switch (step) {
    case "borrow":
      return `Both borrow $${count(day.loan, 0)} on 500 shares of a fund.`;
    case "fall":
      return "A share falls 4.75%, by its dividend. Somebody tries to liquidate.";
    case "dividend":
      return "The dividend arrives, in new shares.";
    case "compare":
      return day.ends.plain === undefined
        ? "Your run stops here, and Blend alone is still selling. The recorded day went on until the sale was over."
        : `The same healthy loan, three ways. SplitProof leaves ${dollars(saved(day))} more than Blend alone.`;
    default:
      return "The same shares go into both.";
  }
}

/** What is going on while the next step of the large dividend is on its way. */
export const DOING_DAY: Partial<Record<Step, string>> = {
  borrow: "Opening two pools and the same $10,000 loan in each…",
  fall: "The fund announces its dividend, and its value falls…",
  dividend: "The dividend is on its way to both…",
  compare: "Paying the loan back and taking the shares home…",
};

/** What the drawing shows on the day of the large dividend, for whoever cannot see it. */
export function drawingDay(side: Side, step: Step | null): string {
  const paid = step === "dividend" || step === "compare";
  if (side === "vault") return drawing(side, paid ? "dividend" : null);
  if (paid) return "More than half of your shares are for sale. The dividend's new shares went to the pool's insurance fund.";
  return step === "fall" ? "More than half of your shares are for sale." : drawing(side, null);
}

/** The rows of the receipts of a large dividend: what each one is, and the names that go in it. */
const ROWS_DAY: readonly [title: string, plain: readonly string[], vault: readonly string[]][] = [
  ["Approval", ["Approval", "Pool approved"], ["Approval"]],
  ["Borrow", ["Loan"], ["Loan", "Announcement"]],
  // One feed gives the value of a share to both.
  ["Fall", ["Fall"], ["Fall"]],
  ["Somebody tries to liquidate", ["Auction started"], ["Refused"]],
  ["Dividend", ["Dividend", "Insurance fund"], ["Dividend", "New price"]],
  ["The way home", ["Liquidator approved", "Sold", "Pay back"], ["Pay back", "Withdraw"]],
];
export type Line = { title: string } & Record<Side, Receipt[]>;

/** The receipts of a large dividend as a table. Each try to liquidate says how it ended. */
export function linesDay({ receipts, answers }: Large): Line[] {
  const plain = named(receipts, "plain", answers.plain);
  const vault = named(receipts, "vault", answers.vault);
  const pick = (from: Receipt[], names: readonly string[]) =>
    names.flatMap((name) => from.filter((one) => one.name === name || one.name?.startsWith(`${name},`)));
  return ROWS_DAY.map(([title, left, right]) => ({
    title,
    plain: pick(title === "Fall" ? vault : plain, left),
    vault: pick(vault, right),
  }));
}
/** The receipts of one night as the same table. */
export const lines = ({ receipts }: Run): Line[] =>
  ROWS.map((row) => ({ title: ROW[row], plain: receipts[row]?.plain ?? [], vault: receipts[row]?.vault ?? [] }));

/** Everything on screen that depends on the step, for either story. */
export type View = {
  tally(side: Side): { number: string; unit: string };
  drawing(side: Side): string;
  say: string;
  /** What the borrower has more with SplitProof, once the numbers show it. */
  more: string;
  /** The dividend arrived, and a part of the shares is for sale or sold in Blend alone. */
  paid: boolean;
  sold: boolean;
};
export const viewNight = (step: Step | null, run: Run): View => {
  const paid = step !== null && step !== "borrow";
  return {
    tally: (side) => tally(side, step, run),
    drawing: (side) => drawing(side, step),
    say: sentence(step, run),
    more: paid ? `+${count(kept(run))}` : "",
    paid,
    sold: false,
  };
};
export const viewDay = (step: Step | null, day: Large): View => {
  const paid = step === "dividend" || step === "compare";
  return {
    tally: (side) => tallyDay(side, step, day),
    drawing: (side) => drawingDay(side, step),
    say: sentenceDay(step, day),
    more: step === "compare" && day.ends.plain !== undefined ? `+${dollars(saved(day))}` : "",
    paid,
    sold: paid || step === "fall",
  };
};

/** Under the receipts. */
export const NOTE: Record<Story, string> = {
  large:
    "One transaction lowers the value for both loans. Blend's sale starts at nothing, and the liquidator waits until it is worth it.",
  night: "The fund approves everybody in one transaction, and pays both loans in another.",
};

/** The days that are not a dividend, and the split of a stock. */
export type Shown = Exclude<Case, "dividend"> | "split";

/** How each day ended, and why. */
export const CASE: Record<Shown, string> = {
  crash:
    "Nobody announced a dividend, so SplitProof gives the lower value at once. A liquidator buys a part of the loan, the borrower pays the rest, and the lender gets everything back.",
  mismatch:
    "Only a tenth of the new shares arrived, and that does not explain the fall. SplitProof gives no price, and the borrower can still pay back.",
  split:
    "The shares in a token change first, and the price of a share is still the old one. Blend alone lends $20,000 more on that. SplitProof gives no price until both have changed.",
};

/** Where Blend alone was not run on testnet, why. */
export const NO_RECEIPT: Partial<Record<Shown, string>> = {
  crash: "Not in your run. The recorded one in Blend alone also paid the lender in full.",
  mismatch: "Expected, and not run on testnet. It sees the same fall as with the dividend.",
};

/** The end of a crash that the visitor runs. The rest of it takes a quarter of an hour. */
export const CRASHED =
  "SplitProof gave the lower value at once, and a part of the loan is for sale. The recorded run goes on until the lender has everything back.";

/** Each try at the split is one transaction for both pools: what it is called on each side. */
const SPLIT: Record<string, Record<Side, string>> = {
  opened: { plain: "Loan", vault: "Loan" },
  struck: { plain: "Lent $20,000", vault: "Refused, no price" },
  retried: { plain: "Refused, not enough stock", vault: "Refused, not enough stock" },
  lent: { plain: "Refused, not enough stock", vault: "Lent $500" },
};
export const splitReceipts = (frames: readonly { step: string; hash: string }[], side: Side): Receipt[] =>
  frames.flatMap(({ step, hash }) => (SPLIT[step] ? { hash, name: SPLIT[step][side] } : []));

/** What each pool has to say in each case, every time somebody tries to liquidate the loan. */
export const ANSWERS: Record<Case, Partial<Record<Side, readonly Answer[]>>> = {
  dividend: { plain: ["went-through"], vault: ["no-price", "healthy-loan"] },
  crash: { vault: ["went-through"] },
  mismatch: { vault: ["no-price", "no-price"] },
};

/** What a try to liquidate is called, by what the pool said. Blend sells in an auction, which takes a while. */
const TRIED: Partial<Record<Answer, string>> = {
  "went-through": "Auction started",
  "no-price": "Refused, no price",
  "healthy-loan": "Refused, the loan is healthy",
};

/** The receipts of one side of a day, and what the pool said each time somebody tried to liquidate. */
export function named(receipts: readonly Receipt[], side: Side, answers: readonly Answer[] = []): Receipt[] {
  const said = [...answers];
  const mine = receipts.filter((receipt) => (receipt.side ?? "vault") === side);
  // The run that goes on until everybody is home has a receipt for the auction and one for who bought.
  const whole = mine.some(({ name }) => name === "Sale");
  return mine.map(({ hash, name }) => {
    if (whole && name === "Sale") return { hash, name: TRIED["went-through"]! };
    if (whole && name === "Liquidation") return { hash, name: "Sold" };
    if (name !== "Liquidation") return { hash, ...(name && { name }) };
    return { hash, name: TRIED[said.shift()!] ?? "Refused" };
  });
}

/** A night is only the last one for a day. After that it goes by its date. */
export function nightWords({ paid, date, amount, payments }: Omit<Night, "rate">, now: number) {
  const last = now - paid < 24 * 3_600_000 && now >= paid;
  return {
    when: last ? "Last night on Stellar" : "BENJI's dividend on Stellar",
    amount: `${count(Math.floor(amount), 0)} BENJI`,
    who: `in ${count(payments, 0)} payments on ${day(date, false)}`,
  };
}

/** The results that anyone can read again from Stellar testnet, as `index.html` gives them. */
export const RESULTS = {
  "ends-plain": "$11,274.56",
  "ends-vault": "$11,991.49",
  "night-plain": "1,000,000.00",
  "night-vault": "1,000,113.30",
  "fund-plain": "113.30",
  "fund-vault": "0.00",
  "sale-plain": "281.74 shares for sale",
  "sale-vault": "Nothing for sale",
  "crash-plain": "$10,700.04",
  "crash-vault": "$10,700.04",
  "split-plain": "$16,807 or more",
  "split-vault": "$0.00",
  "code-plain": "5 of 5",
  "code-vault": "5 of 5",
} as const;
export type Result = keyof typeof RESULTS;
export type Found = { right: boolean; found: string };

/** What the page says once every result was read, or could not be. */
export function checked(found: readonly (Found | null)[]): string {
  const right = found.filter((one) => one?.right).length;
  const silent = found.filter((one) => !one).length;
  const all = found.length;
  if (silent) return `${right} of ${all} match. Stellar did not answer for ${silent}.`;
  if (right < all) return `${right} of ${all} match. The others changed since the run was recorded.`;
  return `All ${all} match what Stellar has right now.`;
}

/** The accounts at the end of a recorded story, read again. */
export function balances(all: readonly Found[]): string {
  const [last, ...first] = all.map(({ found }) => found).reverse();
  const said = all.every(({ right }) => right) ? "They match." : "They changed since the run was recorded.";
  return `The recorded accounts have ${first.reverse().join(", ")} and ${last} on Stellar now. ${said}`;
}

/** The tokens that the page shows with their value of today. */
export const TODAY = ["SNDK", "COST", "SGOV", "SPY"] as const;

/** One token: what a share is worth, how many it stands for, and what SplitProof tells a pool. */
export function tokenWords(shares: number, dollars: number | null): [share: string, shares: string, token: string] {
  const many = shares.toLocaleString("en-US", { maximumFractionDigits: 6 });
  // Around a split, no price is the right answer.
  if (dollars === null) return ["Waiting", many, "No price for now"];
  return [`$${count(dollars / shares)}`, many, `$${count(dollars)}`];
}

/** The three steps of the loan on a stock once they are done, from what each one says. */
export function loanStep(index: number, say: string): [title: string, detail: string] {
  const amount = /\$[\d,.]*\d/.exec(say)?.[0] ?? "";
  if (index === 0) return [`Borrowed ${amount}`, "One SanDisk token went in"];
  // Nobody signs this one, so there is no receipt.
  if (index === 1) return [`Refused ${amount} more`, "In a simulation: the token does not cover it"];
  return ["Paid back", "The token came home"];
}

/** When the prices on screen are from. They reach testnet once an hour. */
export function todayFrom(time: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  const ago = minutes < 1 ? "less than a minute" : minutes < 120 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : `${Math.round(minutes / 60)} hours`;
  return `Read from Stellar testnet right now. The latest price is from ${ago} ago.`;
}
