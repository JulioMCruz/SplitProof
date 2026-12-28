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
      return `You keep ${extra} more shares.`;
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

/** How each day ended, and why. */
export const CASE: Record<Case, string> = {
  dividend:
    "The fund announced the dividend, so SplitProof gave no price until the new shares were there. Then the loan was as safe as before. The vault takes no deposits in between, and leaving always works.",
  crash:
    "Nobody announced a dividend, so SplitProof gave the lower value at once and the pool could liquidate.",
  mismatch:
    "Only a tenth of the new shares arrived, and that does not explain the fall. SplitProof gave no price, and the borrower could still pay back.",
};

/** What the pool has to say in each case, every time somebody tries to liquidate the loan. */
export const ANSWERS: Record<Case, readonly Answer[]> = {
  dividend: ["no-price", "healthy-loan"],
  crash: ["went-through"],
  mismatch: ["no-price", "no-price"],
};

/** The receipts of one day, and what the pool said in the ones where somebody tried to liquidate. */
export function named(receipts: readonly Receipt[], answers: readonly Answer[]): Receipt[] {
  const said = [...answers];
  return receipts.map(({ hash, name }) => {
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
