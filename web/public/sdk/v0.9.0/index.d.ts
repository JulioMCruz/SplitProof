import { verifyHistory } from "./decision-log.ts";
export type { Action, Entry } from "./decision-log.js";
export type { TestTicket } from "./ticket.js";
import { exampleIntent, fetchProposal, verifyProposal, signReview, verifyReview, observationHash } from "./proposal.ts";
export type { ProposalIntent, ProposalFile, ProposalBody, CuratorReceipt } from "./proposal.js";
import { poolExposure, poolRequests } from "./pool-exposure.ts";
export type { PoolExposure, PoolBook, PoolRequest } from "./pool-exposure.js";
import { creditTradeoff } from "./tradeoff.ts";
export type { Tradeoff } from "./tradeoff.js";
import { depth, replayDepth } from "./depth.ts";
export type { DepthReport, AssetDepth, Book, Candidate } from "./depth.js";
import type { Coverage, Study } from "./exit-model.js";
export type { Study, Coverage };
export type Signed<T> = T & {
    issuer: string;
    issuedAt: number;
    keyId: string;
    signatureVersion: number;
    signature: string;
};
export type Request = {
    asset: string;
    collateralUSD: 10 | 50 | 100 | 1000;
    requestedLoan: number | string;
    /** Outstanding debt against the same exit, in USD. Defaults to zero. */
    existingDebt?: number | string;
};
export type Reason = "WITHIN_LIMIT" | "INSUFFICIENT_EXIT_LIQUIDITY" | "LTV_LIMIT" | "NO_ROUTE" | "ROUTE_UNAVAILABLE" | "REFERENCE_HOLD" | "EXPIRED" | "FUTURE_REPORT" | "INVALID_REPORT" | "SOURCE_UNAVAILABLE";
export type Assessment = {
    mode: "live" | "replay";
    advisoryOnly: true;
    asset: string;
    collateralUSD: number;
    requestedLoan: string;
    existingDebt: string;
    decision: "PASS" | "REJECT" | "HOLD";
    reason: Reason;
    verified: boolean;
    quotedUSDC: string | null;
    maximumCredit: string | null;
    availableCredit: string | null;
    observedAt: number | null;
    expiresAt: number | null;
    report: Signed<Study> | null;
};
/** Verify a saved exit report. Signature and schema only. Evaluate separately for freshness. */
declare function verify(report: unknown, asset: string): Promise<boolean>;
/** Read the signed, five-minute mainnet listing screen for the two monitored pools. */
declare function coverage(): Promise<Signed<Coverage>>;
export type LiquidationInput = Request & {
    slippageBps: number;
    delaySeconds: number;
    /** Discount of USDC versus USD, separate from execution slippage. */
    depegBps?: number;
    feeUSD?: string | number;
};
export type Liquidation = Assessment & {
    scenario: {
        signed: false;
        slippageBps: number;
        depegBps: number;
        delaySeconds: number;
        feeUSD: string;
    };
    baseDecision: Assessment["decision"];
    baseLimit: string | null;
    executionAt: number | null;
    totalDebt: string;
    proceedsUSDC: string | null;
    netUSD: string | null;
    shortfallUSD: string | null;
};
export type ExitPair = {
    asset: string;
    loanA: string | number;
    loanB: string | number;
    slippageBps: number;
    delaySeconds: number;
};
export type PairDecision = {
    mode: Assessment["mode"];
    advisoryOnly: true;
    verified: boolean;
    decision: Assessment["decision"];
    reason: Reason | "LOT_MISMATCH" | "QUOTE_SKEW" | "SHARED_LIMIT" | "INDIVIDUAL_LIMIT";
    report: Signed<Study> | null;
    expiresAt: number | null;
    loanA: string;
    loanB: string;
    slippageBps: number;
    delaySeconds: number;
    comparison: null | {
        lot: string;
        combinedLot: string;
        singleUSDC: string;
        combinedUSDC: string;
        naiveUSDC: string;
        quotedGapUSD: string;
        remainingForB: string;
        singleLimit: string;
        sharedLimit: string;
        splitDecisions: ["PASS" | "REJECT", "PASS" | "REJECT"];
        routeSkewSeconds: number;
    };
};
/** Read-only advisory checks. No wallet, transaction, signing key or RPC write. */
export declare const SplitProof: Readonly<{
    creditTradeoff: typeof creditTradeoff;
    verifyHistory: typeof verifyHistory;
    poolExposure: typeof poolExposure;
    poolRequests: typeof poolRequests;
    exampleIntent: typeof exampleIntent;
    fetchProposal: typeof fetchProposal;
    verifyProposal: typeof verifyProposal;
    signReview: typeof signReview;
    verifyReview: typeof verifyReview;
    observationHash: typeof observationHash;
    assets: readonly string[];
    verify: typeof verify;
    coverage: typeof coverage;
    depth: typeof depth;
    replayDepth: typeof replayDepth;
    compareExits: (input: ExitPair, report?: unknown) => Promise<PairDecision>;
    replayExits: (input: ExitPair, report: unknown) => Promise<PairDecision>;
    /** Signed source, local assumptions. A delayed execution must still be fresh. */
    liquidate: (input: LiquidationInput, report?: unknown) => Promise<Liquidation>;
    replayLiquidation: (input: LiquidationInput, report: unknown) => Promise<Liquidation>;
    evaluate: (input: Request, report?: unknown) => Promise<Assessment>;
    /** Inspect a saved observation at issuance time. Never use a replay for new credit. */
    replay: (input: Request, report: unknown) => Promise<Assessment>;
}>;
