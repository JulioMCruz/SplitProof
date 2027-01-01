import { type PoolBook } from "./pool-exposure.ts";
export type ProposalIntent = {
    mode: "example" | "live";
    pool: string;
    accounts: string[];
    account: string;
    amount: string;
    shockBps: number;
    aprBps: number;
    reference: string;
};
export declare const exampleIntent: (index?: number) => ProposalIntent;
export declare function normalizeIntent(i: ProposalIntent): ProposalIntent;
export declare function observationHash(snapshot: unknown): Promise<string>;
export declare function proposalResult(intent: ProposalIntent, book: PoolBook): {
    request: {
        account: any;
        requested: string;
        decision: string;
        constrainedBy: string;
        accountRoom: string;
        sharedRoom: string;
        available: string;
        proposed: string;
        reduction: string;
        sharedAfter: string;
        accountAfter: string;
    };
    aggregate: string;
    deficit: string;
    interest30d: string;
};
export type ProposalSnapshot = {
    kind: string;
    pool: string;
    accounts: string[];
    ledger: number;
    at: number;
    network: string;
};
export type ProposalBody = {
    kind: "credit-proposal-v1";
    policy: "splitproof-account-v1";
    network: "public";
    advisoryOnly: true;
    poolCalled: false;
    intent: ProposalIntent;
    ledger: number;
    observedAt: number;
    priceAt: number;
    expiresAt: number;
    snapshotHash: string;
    book: PoolBook;
    result: ReturnType<typeof proposalResult>;
};
export type ProposalFile = {
    proposal: ProposalBody & {
        issuer: string;
        issuedAt: number;
        keyId: string;
        signatureVersion: number;
        signature: string;
    };
    snapshot: ProposalSnapshot;
};
export declare function expiry(mode: ProposalIntent["mode"], at: number, priceAt: number): number;
export declare function inspectProposal(file: ProposalFile, expected: ProposalIntent, issuerKey?: {
    algorithm: string;
    keyId: string;
    spki: string;
}): Promise<{
    state: string;
    verified: true;
    advisoryOnly: true;
    file: ProposalFile;
}>;
export declare const verifyProposal: (file: ProposalFile, expected: ProposalIntent) => Promise<{
    state: string;
    verified: true;
    advisoryOnly: true;
    file: ProposalFile;
}>;
export declare function proposalQuery(input: ProposalIntent): URLSearchParams;
export declare function fetchProposal(input: ProposalIntent): Promise<{
    state: string;
    verified: true;
    advisoryOnly: true;
    file: ProposalFile;
}>;
export type CuratorReceipt = {
    kind: "curator-review-v1";
    action: "REVIEWED_ONLY";
    proposalHash: string;
    reviewedAt: number;
    signature: string;
};
/** Accept a caller-controlled, non-exportable Ed25519 key. No private key is sent. */
export declare function signReview(file: ProposalFile, intent: ProposalIntent, privateKey: CryptoKey): Promise<CuratorReceipt>;
export declare function verifyReview(file: ProposalFile, intent: ProposalIntent, receipt: CuratorReceipt, expectedPublicKey: CryptoKey): Promise<{
    state: string;
    verified: true;
    advisoryOnly: true;
    file: ProposalFile;
    reviewed: true;
}>;
