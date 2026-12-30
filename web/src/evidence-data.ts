import { RESULTS, type Result } from "./home-words.ts";
import stocks from "./recorded.json" with { type: "json" };
import fund from "./fund-recorded.json" with { type: "json" };

export const timeline = [
  ["struck", "$20,000 requested", "Only the unprotected pool lends."],
  ["retried", "$20,000 retried", "Both refuse after the price updates."],
  ["lent", "$500 requested", "Only the protected pool lends."],
].map(([step, title, detail]) => ({
  title, detail,
  hash: stocks.runs["count-first"].frames.find(frame => frame.step === step)!.hash,
}));

const cases = {
  asks: "SanDisk · $20,000 during the split",
  again: "SanDisk · $500 after reopening",
  offer: "Price first · Healthy loan auction",
  falls: "IBM · Auction after a 22% drop",
  split: "SanDisk · Unbacked debt",
  early: "Price first · Loan status",
  pause: "IBM · Debt blocked from liquidation",
  ends: "Large dividend · Borrower’s final balance",
  night: "One night · Shares returned",
  fund: "One night · Shares paid to insurance",
  sale: "Large dividend · Healthy loan",
  crash: "Fund crash · Lender’s final balance",
  code: "Blend v2.1 · Pool code matches",
};
type Case = keyof typeof cases;
const receipts: Partial<Record<Case, string>> = {
  asks: timeline[0]!.hash,
  again: timeline[2]!.hash,
  offer: stocks.runs["price-first"].frames.find(frame => frame.step === "struck")!.hash,
  falls: stocks.runs.crash.frames.find(frame => frame.step === "struck")!.hash,
};

export const checks = (Object.keys(cases) as Case[]).map(key => {
  const receipt = receipts[key];
  const stock = receipt || ["split", "early", "pause"].includes(key);
  const date = stock ? stocks.date : key === "ends" ? fund.whole.dividend.date
    : key === "crash" ? fund.whole.crash.date : key === "code" ? "All runs" : fund.date;
  const ids = (Object.keys(RESULTS) as Result[]).filter(id => id.startsWith(key + "-"));
  return { title: cases[key], date, receipt, ids, source: receipt ? "Receipt" : key === "code" ? "Contract code" : "Current state" };
});

export function side(id: Result) {
  if (id.endsWith("-solo")) return "Vault alone";
  if (id.endsWith("-vault")) return "With SplitProof";
  return id === "pause-plain" || id === "falls-plain" ? "20% pause" : "Without SplitProof";
}
