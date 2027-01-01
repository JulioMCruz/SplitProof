import { type Qty, type Reference } from "./exit-model.ts";
export type Candidate = {
    via: string[];
    out: string;
};
export type Book = {
    host: string;
    ledger: number;
    date: number;
    at: number;
    amount: string;
    symbol: string;
    routes: Candidate[];
};
export type AssetDepth = {
    symbol: string;
    id: string;
    ref: Reference | null;
    count: Qty | null;
    at: number;
    sdf: Book | null;
    lobstr: Book | null;
};
export type DepthReport = {
    kind: "depth-v1";
    network: "public";
    advisoryOnly: true;
    started: number;
    completed: number;
    issuedAt: number;
    rows: AssetDepth[];
};
type Verdict = "PASS" | "REJECT" | "HOLD";
export declare function scenario(row: AssetDepth, debt: bigint, at: number): {
    base: {
        decision: Verdict;
        reason: string;
        quote: Candidate | null;
        limit: string | null;
    };
    stress: {
        decision: Verdict;
        reason: string;
        quote: Candidate | null;
        limit: string | null;
    };
    removed: null;
} | {
    base: {
        decision: Verdict;
        reason: string;
        quote: Candidate | null;
        limit: string | null;
    };
    stress: {
        decision: Verdict;
        reason: string;
        quote: Candidate | null;
        limit: string | null;
    };
    removed: string;
};
export declare function replayDepth(input: unknown, requestedUSD: string): Promise<{
    mode: "replay";
    advisoryOnly: boolean;
    requestedUSD: string;
    report: DepthReport;
    rows: ({
        symbol: string;
        id: string;
        ref: Reference | null;
        count: Qty | null;
        at: number;
        sdf: Book | null;
        lobstr: Book | null;
        base: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        stress: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        removed: null;
    } | {
        symbol: string;
        id: string;
        ref: Reference | null;
        count: Qty | null;
        at: number;
        sdf: Book | null;
        lobstr: Book | null;
        base: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        stress: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        removed: string;
    })[];
}>;
export declare function depth(requestedUSD: string): Promise<{
    advisoryOnly: boolean;
    requestedUSD: string;
    report: DepthReport;
    mode: "live";
    expiresAt: number;
    rows: ({
        symbol: string;
        id: string;
        ref: Reference | null;
        count: Qty | null;
        at: number;
        sdf: Book | null;
        lobstr: Book | null;
        base: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        stress: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        removed: null;
    } | {
        symbol: string;
        id: string;
        ref: Reference | null;
        count: Qty | null;
        at: number;
        sdf: Book | null;
        lobstr: Book | null;
        base: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        stress: {
            decision: Verdict;
            reason: string;
            quote: Candidate | null;
            limit: string | null;
        };
        removed: string;
    })[];
}>;
export {};
