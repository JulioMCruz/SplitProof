export { signAdvisory, verifyAdvisory } from "./advisory.ts";
export type { DeskOrder, DeskReceipt } from "./advisory.js";
export { firstScreen } from "./screen.ts";
export { depthTest } from "./blend-depth.ts";
import {verifyHistory} from "./decision-log.ts";
export type {Action,Entry} from "./decision-log.js";
export type {TestTicket} from "./ticket.js";
import {exampleIntent,fetchProposal,verifyProposal,signReview,verifyReview,observationHash} from "./proposal.ts";
export type {ProposalIntent,ProposalFile,ProposalBody,CuratorReceipt} from "./proposal.js";
import {poolExposure,poolRequests} from "./pool-exposure.ts";
export type {PoolExposure,PoolBook,PoolRequest} from "./pool-exposure.js";
import {creditTradeoff} from "./tradeoff.ts";
export type {Tradeoff} from "./tradeoff.js";
import {depth,replayDepth} from "./depth.ts";
export type {DepthReport,AssetDepth,Book,Candidate} from "./depth.js";
import { authentic } from "./verify-report.ts";
import { catalog, clock, decimal, hold, scale, sizes, units, validCoverage, validStudy } from "./exit-model.ts";
import type { Coverage, Study } from "./exit-model.js";

export type { Study, Coverage };
export type Signed<T> = T & {
  issuer: string; issuedAt: number; keyId: string; signatureVersion: number; signature: string;
};
export type Request = {
  asset: string;
  collateralUSD: 10 | 50 | 100 | 1000;
  requestedLoan: number | string;
  /** Outstanding debt against the same exit, in USD. Defaults to zero. */
  existingDebt?: number | string;
};
export type Reason = "WITHIN_LIMIT" | "INSUFFICIENT_EXIT_LIQUIDITY" | "LTV_LIMIT" |
  "NO_ROUTE" | "ROUTE_UNAVAILABLE" | "REFERENCE_HOLD" | "EXPIRED" |
  "FUTURE_REPORT" | "INVALID_REPORT" | "SOURCE_UNAVAILABLE";
export type Assessment = {
  mode: "live" | "replay"; advisoryOnly: true;
  asset: string; collateralUSD: number; requestedLoan: string; existingDebt: string;
  decision: "PASS" | "REJECT" | "HOLD"; reason: Reason;
  verified: boolean; quotedUSDC: string | null; maximumCredit: string | null;
  availableCredit: string | null; observedAt: number | null; expiresAt: number | null;
  report: Signed<Study> | null;
};

const endpoint = "https://splitproof.cc/api/markets";
const assets = Object.freeze(catalog.map(stock => stock.symbol));

function amount(input: unknown, zeroAllowed = false): bigint {
  if (typeof input !== "string" && typeof input !== "number") throw new TypeError("Invalid USD amount");
  // Small numeric literals stringify using exponent notation. Never round a caller's debt down.
  const value = typeof input === "number" && input > 0 && input < 0.000001
    && Number(input.toFixed(7)) === input ? input.toFixed(7) : String(input);
  if (!/^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(value)) throw new RangeError("Use USD with at most seven decimals");
  const n = units(value);
  if (!zeroAllowed && !n) throw new RangeError("Loan must be positive");
  return n;
}

function validate(input: Request) {
  const { asset, collateralUSD, requestedLoan, existingDebt = 0 } = input;
  if (!assets.includes(asset) || !sizes.includes(collateralUSD)) throw new RangeError("Unknown ticker or collateral size");
  return { asset, collateralUSD, loan: amount(requestedLoan), debt: amount(existingDebt, true) };
}

async function load(query: string) {
  const res = await fetch(endpoint + query, {
    signal: AbortSignal.timeout(query ? 15000 : 45000), redirect: "error", cache: "no-store",
  });
  if (!res.ok) throw new Error("Unavailable market report");
  return res.json();
}

type Report = Signed<Study> | Signed<Coverage>;
async function checked(candidate: unknown, expected: string): Promise<Report | null> {
  try {
    // Only evaluate the exact data that was checked, even if the caller mutates its object.
    const r = structuredClone(candidate) as Report;
    if (!r || r.advisoryOnly !== true || ![r.started, r.completed, r.issuedAt].every(t => Number.isSafeInteger(t) && t > 0)
      || r.started > r.completed || r.completed > r.issuedAt || !await authentic(r)) return null;
    if (expected === "listing-v1") return r.kind === expected && validCoverage(r) ? r : null;
    if (r.kind !== "exit-v1" || !validStudy(r, expected)) return null;
    if (r.reason !== null && (typeof r.reason !== "string" || !r.reason)) return null;
    if (!r.reason && (!r.ref || r.ref.halted !== false || r.sales.some(s => !Number.isSafeInteger(s.at)))) return null;
    return r;
  } catch { return null; }
}

// Only freshly fetched and verified observations may wait for a small clock
// offset. Never widen expiry or accept an observation before it is issued.
async function waitForIssue(issuedAt: number) {
  const remaining = issuedAt * 1000 - Date.now();
  if (remaining > 0 && remaining <= 5000) await new Promise<void>(resolve => setTimeout(resolve,remaining+20));
}

/** Verify a saved exit report. Signature and schema only. Evaluate separately for freshness. */
async function verify(report: unknown, asset: string) {
  return assets.includes(asset) && (await checked(report, asset)) !== null;
}

/** Read the signed, five-minute mainnet listing screen for the two monitored pools. */
async function coverage(): Promise<Signed<Coverage>> {
  const doc = await checked(await load(""), "listing-v1");
  if (doc) await waitForIssue(doc.issuedAt);
  const now = clock();
  if (doc?.kind !== "listing-v1" || doc.issuedAt > now || now - doc.started >= 300
    || doc.pools.some(p => !p.ledger || !p.oracle || !p.reserves.length)) {
    throw new Error("Incomplete, invalid or stale coverage");
  }
  return doc;
}

async function assess(input: Request, mode: Assessment["mode"], supplied: unknown): Promise<Assessment> {
  const { asset, collateralUSD, loan, debt } = validate(input);
  const base: Assessment = {
    mode, advisoryOnly: true, asset, collateralUSD, requestedLoan: decimal(loan), existingDebt: decimal(debt),
    decision: "HOLD", reason: "SOURCE_UNAVAILABLE", verified: false, quotedUSDC: null,
    maximumCredit: null, availableCredit: null, observedAt: null, expiresAt: null, report: null,
  };
  let candidate = supplied;
  if (mode === "live" && supplied === undefined) {
    try { candidate = await load("?asset=" + encodeURIComponent(asset)); }
    catch { return base; }
  }
  const report = await checked(candidate, asset);
  if (report?.kind !== "exit-v1") return { ...base, reason: "INVALID_REPORT" };
  if (mode === "live" && supplied === undefined) await waitForIssue(report.issuedAt);
  const now = mode === "live" ? clock() : report.issuedAt;
  const expiresAt = Math.min(report.started + 60, (report.ref?.at ?? report.started) + 300);
  const signed = { ...base, verified: true, observedAt: report.started, expiresAt, report };
  if (report.issuedAt > now) return { ...signed, reason: "FUTURE_REPORT" };
  if (now >= expiresAt) return { ...signed, reason: "EXPIRED" };
  if (report.reason || hold(report.ref, report.count, now)) return { ...signed, reason: "REFERENCE_HOLD" };
  const sale = report.sales.find(s => s.usd === collateralUSD)!;
  if (sale.state !== "route" || !sale.out) {
    return { ...signed, reason: sale.state === "no-route" ? "NO_ROUTE" : "ROUTE_UNAVAILABLE" };
  }
  const quoted = units(sale.out);
  const ltv = BigInt(collateralUSD) * scale * 7n / 10n;
  const exit = quoted * 9n / 10n;
  const limit = exit < ltv ? exit : ltv;
  const available = limit > debt ? limit - debt : 0n;
  const pass = loan <= available;
  return {
    ...signed, quotedUSDC: decimal(quoted), maximumCredit: decimal(limit), availableCredit: decimal(available),
    decision: pass ? "PASS" : "REJECT",
    reason: pass ? "WITHIN_LIMIT" : exit < ltv ? "INSUFFICIENT_EXIT_LIQUIDITY" : "LTV_LIMIT",
  };
}

export type LiquidationInput = Request & {
  slippageBps: number;
  delaySeconds: number;
  /** Discount of USDC versus USD, separate from execution slippage. */
  depegBps?: number;
  feeUSD?: string | number;
};
export type Liquidation = Assessment & {
  scenario: { signed: false; slippageBps: number; depegBps: number; delaySeconds: number; feeUSD: string };
  baseDecision: Assessment["decision"];
  baseLimit: string | null;
  executionAt: number | null;
  totalDebt: string;
  proceedsUSDC: string | null;
  netUSD: string | null;
  shortfallUSD: string | null;
};
function integer(x:number, max:number) {
  if (!Number.isSafeInteger(x) || x < 0 || x > max) throw new RangeError("Invalid stress assumption");
  return x;
}
async function liquidate(input: LiquidationInput, mode: Assessment["mode"], supplied: unknown): Promise<Liquidation> {
  const slippageBps = integer(input.slippageBps, 10000);
  const depegBps = integer(input.depegBps === undefined ? 0 : input.depegBps, 10000);
  const delaySeconds = integer(input.delaySeconds, 86400);
  const fee = amount(input.feeUSD === undefined ? 0 : input.feeUSD, true);
  const base = await assess(input, mode, supplied);
  const debt = units(base.existingDebt);
  const total = debt + units(base.requestedLoan);
  const asOf = mode === "live" ? clock() : base.report?.issuedAt;
  const executionAt = asOf === undefined ? null : asOf + delaySeconds;
  const result: Liquidation = {
    ...base, scenario: { signed:false, slippageBps, depegBps, delaySeconds, feeUSD:decimal(fee) },
    executionAt, baseDecision:base.decision, baseLimit:base.maximumCredit, totalDebt:decimal(total),
    proceedsUSDC:null, netUSD:null, shortfallUSD:null, maximumCredit:null, availableCredit:null,
  };
  if (base.decision === "HOLD" || base.quotedUSDC === null) return result;
  if (!executionAt || !base.expiresAt || executionAt >= base.expiresAt)
    return { ...result, decision:"HOLD", reason:"EXPIRED" };
  const proceeds = units(base.quotedUSDC) * BigInt(10000 - slippageBps) / 10000n;
  const usd = proceeds * BigInt(10000 - depegBps) / 10000n;
  const net = usd > fee ? usd - fee : 0n;
  const exit = net * 9n / 10n;
  const ltv = BigInt(base.collateralUSD) * scale * 7n / 10n;
  const cap = exit < ltv ? exit : ltv;
  const fits = total <= cap;
  return {
    ...result, decision:fits ? "PASS" : "REJECT",
    reason:fits ? "WITHIN_LIMIT" : exit < ltv ? "INSUFFICIENT_EXIT_LIQUIDITY" : "LTV_LIMIT",
    proceedsUSDC:decimal(proceeds), netUSD:decimal(net), shortfallUSD:decimal(total > net ? total - net : 0n),
    maximumCredit:decimal(cap), availableCredit:decimal(cap > debt ? cap - debt : 0n),
  };
}

export type ExitPair = {
  asset: string; loanA: string | number; loanB: string | number;
  slippageBps: number; delaySeconds: number;
};
export type PairDecision = {
  mode: Assessment["mode"]; advisoryOnly: true; verified: boolean;
  decision: Assessment["decision"]; reason: Reason | "LOT_MISMATCH" | "QUOTE_SKEW" | "SHARED_LIMIT" | "INDIVIDUAL_LIMIT";
  report: Signed<Study> | null; expiresAt: number | null;
  loanA: string; loanB: string; slippageBps: number; delaySeconds: number;
  comparison: null | {
    lot: string; combinedLot: string; singleUSDC: string; combinedUSDC: string;
    naiveUSDC: string; quotedGapUSD: string; remainingForB: string;
    singleLimit: string; sharedLimit: string; splitDecisions: ["PASS"|"REJECT","PASS"|"REJECT"];
    routeSkewSeconds: number;
  };
};

// A liquidation of two equal lots needs its own observed path. Never add
// the standalone bids, interpolate outputs, or round the sale quantity up.
async function pair(input: ExitPair, mode: Assessment["mode"], supplied: unknown): Promise<PairDecision> {
  const {asset}=input;
  const a=amount(input.loanA), b=amount(input.loanB);
  const slippageBps=integer(input.slippageBps,10000), delaySeconds=integer(input.delaySeconds,86400);
  const single=await liquidate({asset,collateralUSD:50,requestedLoan:decimal(a),slippageBps,delaySeconds},mode,supplied);
  const {report,expiresAt,verified}=single;
  const base:PairDecision={mode,report,expiresAt,verified,advisoryOnly:true,decision:"HOLD",reason:single.reason,
    loanA:decimal(a),loanB:decimal(b),slippageBps,delaySeconds,comparison:null};
  if(!report || single.decision==="HOLD" || !single.maximumCredit)return base;
  const lot=report.sales[1], both=report.pair===undefined?report.sales[2]:report.pair;
  const twice=decimal(2n*units(lot.units));
  if(!both || both.units!==twice || both.usd!==100)return {...base,reason:"LOT_MISMATCH"};
  if(!Number.isSafeInteger(both.at)||both.at<report.started||both.at>report.completed||
     !Array.isArray(both.via))return {...base,reason:"INVALID_REPORT"};
  const skew=Math.abs(both.at-lot.at);
  if(skew>3)return {...base,reason:"QUOTE_SKEW"};
  if(both.state!=="route")return {...base,reason:both.state==="no-route"?"NO_ROUTE":"ROUTE_UNAVAILABLE"};
  if(typeof both.out!=="string"||!/^\d{1,12}\.\d{7}$/.test(both.out)||!units(both.out))
    return {...base,reason:"INVALID_REPORT"};
  const one=units(single.maximumCredit), output=units(both.out);
  const stressed=output*BigInt(10000-slippageBps)/10000n*9n/10n;
  const cap=stressed<70n*scale?stressed:70n*scale;
  const left=cap>a?cap-a:0n;
  const each=a<=one&&b<=one;
  const ok=each&&a+b<=cap;
  return {...base,decision:ok?"PASS":"REJECT",reason:ok?"WITHIN_LIMIT":each?"SHARED_LIMIT":"INDIVIDUAL_LIMIT",
    comparison:{lot:lot.units,combinedLot:twice,singleUSDC:single.quotedUSDC!,combinedUSDC:both.out,
      naiveUSDC:decimal(2n*units(single.quotedUSDC!)),quotedGapUSD:decimal(a+b>output?a+b-output:0n),
      remainingForB:decimal(a>one?0n:left<one?left:one),singleLimit:decimal(one),sharedLimit:decimal(cap),
      splitDecisions:[a<=one?"PASS":"REJECT",b<=one?"PASS":"REJECT"],routeSkewSeconds:skew}};
}

/** Read-only advisory checks. No wallet, transaction, signing key or RPC write. */
export const SplitProof = Object.freeze({
  creditTradeoff,
  verifyHistory, poolExposure, poolRequests, exampleIntent, fetchProposal, verifyProposal, signReview, verifyReview, observationHash,
  assets, verify, coverage, depth, replayDepth,
  compareExits: (input:ExitPair,report?:unknown)=>pair(input,"live",report),
  replayExits: (input:ExitPair,report:unknown)=>pair(input,"replay",report),
  /** Signed source, local assumptions. A delayed execution must still be fresh. */
  liquidate: (input: LiquidationInput, report?: unknown) => liquidate(input, "live", report),
  replayLiquidation: (input: LiquidationInput, report: unknown) => liquidate(input, "replay", report),
  evaluate: (input: Request, report?: unknown) => assess(input, "live", report),
  /** Inspect a saved observation at issuance time. Never use a replay for new credit. */
  replay: (input: Request, report: unknown) => assess(input, "replay", report),
});
