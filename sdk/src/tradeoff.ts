import { units, decimal } from "./exit-model.ts";
export type Tradeoff = {
  standard: string;
  capped: string;
  standardDebt: string;
  cappedDebt: string;
  annualBps: number;
  days: number;
  eventBps: number;
  recoveryBps: number;
  cost?: string;
};
// One horizon, one stress event. Backstop exposure is a conditional liability,
// so the caller must choose both an event probability and a recovery assumption.
export function creditTradeoff(x: Tradeoff) {
  const amount = (s: string) => {
    if (typeof s !== "string" || !/^\d{1,12}(\.\d{1,7})?$/.test(s))
      throw Error("Expected unsigned decimal with up to seven places");
    return units(s);
  };
  const bps = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n > 10000) throw Error("Expected 0 to 10000 basis points");
    return BigInt(n);
  };
  if (!Number.isInteger(x.days) || x.days < 1 || x.days > 365) throw Error("Expected 1 to 365 days");
  const standard = amount(x.standard),
    capped = amount(x.capped),
    cost = amount(x.cost ?? "0");
  if (standard === 0n || capped > standard) throw Error("Invalid principal comparison");
  const cut = standard - capped;
  const shift = amount(x.standardDebt) - amount(x.cappedDebt);
  const annual = bps(x.annualBps),
    prob = bps(x.eventBps),
    unrecovered = 10000n - bps(x.recoveryBps);
  // Keep exact numerators through the decision. Round only displayed amounts.
  const den = 365n * 10000n * 10000n;
  const interest = cut * annual * BigInt(x.days) * 10000n;
  const benefit = shift * unrecovered * 365n;
  const burden = interest + cost * den;
  const net = benefit * prob - burden;
  const threshold = benefit > 0n ? (burden + benefit - 1n) / benefit : null;
  const show = (n: bigint) => {
    const v = n / den;
    return v < 0n ? "-" + decimal(-v) : decimal(v);
  };
  return {
    advisoryOnly: true,
    creditReduction: decimal(cut),
    foregoneInterest: show(interest),
    expectedReduction: show(benefit * prob),
    net: show(net),
    breakEvenBps: threshold === null || threshold > 10000n ? null : Number(threshold),
    outcome: net > 0n ? "FAVOR_CAP" : net < 0n ? "FAVOR_STANDARD" : "EVEN",
  } as const;
}
