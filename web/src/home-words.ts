// What the home page shows and says. No page here, so the tests can read it too.

import type { Case, Landed, Receipt, Row, Side } from "./fund.ts";
import type { Night } from "./night.ts";
import type { Answer } from "./stage.ts";

/** The four steps under the two loans. */
export const STEPS = ["borrow", "dividend", "payback", "compare"] as const;
export type Step = (typeof STEPS)[number];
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
    case null:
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
export const DOING: Record<Step, string> = {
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

/** The three days with a fall, and the split of a stock. */
export type Shown = Case | "split";

/** How each day ended, and why. */
export const CASE: Record<Shown, string> = {
  dividend:
    "Somebody tries to liquidate the same healthy loan in both. Blend alone only sees the fall, and starts to sell the collateral. With SplitProof there is no price until the new shares are there, and then the loan is as safe as before.",
  crash:
    "Nobody announced a dividend, so SplitProof gives the lower value at once. A liquidator buys a part of the loan, the borrower pays the rest, and the lender gets everything back.",
  mismatch:
    "Only a tenth of the new shares arrived, and that does not explain the fall. SplitProof gives no price, and the borrower can still pay back.",
  split:
    "The shares in a token change first, and the price of a share is still the old one. Blend alone lends $20,000 more on that. SplitProof gives no price until both match.",
};

/** Where Blend alone was not run on testnet, why. */
export const NO_RECEIPT: Partial<Record<Shown, string>> = {
  crash: "Expected, and not run on testnet. A real fall is the same in both, and the tests run it in both.",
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

/** The receipts of one side of a day, and what the pool said each time somebody tried to liquidate. */
export function named(receipts: readonly Receipt[], side: Side, answers: readonly Answer[] = []): Receipt[] {
  const said = [...answers];
  const mine = receipts.filter((receipt) => (receipt.side ?? "vault") === side);
  return mine.map(({ hash, name }) => {
    if (name !== "Liquidation") return { hash, ...(name && { name }) };
    return { hash, name: `${name}, ${said.shift() === "went-through" ? "done" : "refused"}` };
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
  "night-plain": "1,000,000.00",
  "night-vault": "1,000,113.30",
  "fund-plain": "113.30",
  "fund-vault": "0.00",
  "sale-plain": "281.74 shares for sale",
  "sale-vault": "Nothing for sale",
  "crash-vault": "$10,700.04",
  "split-plain": "$16,807 or more",
  "split-vault": "$0.00",
  "code-plain": "3 of 3",
  "code-vault": "4 of 4",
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
