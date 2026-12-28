// Writes a run on testnet down in `fund-recorded.json`, for the page to open with and for
// `npm run verify` to check again. The three days with a fall and the liquidation go next to the last
// quiet night.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  SHARES,
  type Case,
  type Contracts,
  type DayStep,
  type Ending,
  type Landed,
  type Receipt,
  type Row,
  type Sale,
  type Side,
} from "./fund.ts";

export type Recorded = {
  date: string;
  /** Shares each side put in, and shares that came back. */
  deposited: number;
  returned: Record<Side, number>;
  receipts: Partial<Record<Row, Partial<Record<Side, Receipt[]>>>>;
  cases: Partial<Record<Case, Receipt[]>>;
  contracts: Contracts;
  days: Partial<Record<Case, Contracts>>;
  /** What everybody had once it was over. */
  liquidation?: { date: string; contracts: Sale; receipts: Receipt[]; ending: Ending };
};

const FILE = new URL("./fund-recorded.json", import.meta.url);

export const recorded = (): Partial<Recorded> =>
  existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};

type Night = { landed: Landed[]; contracts: Contracts };
type Days = { cases: Partial<Record<Case, DayStep[]>>; days: Partial<Record<Case, Contracts>> };
type Liquidation = { steps: DayStep[]; contracts: Sale; ending: Ending };

export function save(run: Night | Days | Liquidation) {
  const now = recorded();
  const date = new Date().toISOString().slice(0, 10);
  if ("ending" in run) {
    const { contracts, steps, ending } = run;
    now.liquidation = { date, contracts, receipts: steps.map(({ receipt }) => receipt), ending };
  } else if ("cases" in run) {
    const receipts = Object.entries(run.cases).map(([one, steps]) => [one, steps.map(({ receipt }) => receipt)]);
    now.cases = Object.fromEntries(receipts);
    now.days = run.days;
  } else {
    const returned = { plain: SHARES, vault: SHARES };
    const receipts: Recorded["receipts"] = {};
    for (const { row, side, receipt, shares } of run.landed) {
      ((receipts[row] ??= {})[side] ??= []).push(receipt);
      if (shares !== undefined) returned[side] = shares;
    }
    Object.assign(now, { date, deposited: SHARES, returned, receipts, contracts: run.contracts });
  }
  writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
}
