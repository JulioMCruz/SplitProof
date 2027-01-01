import { type ProposalIntent, type ProposalFile } from "./proposal.ts";
export type Action = "ACCEPT" | "REDUCE" | "REJECT";
type Row = {
    version: 1;
    proposal: string;
    previous: string;
    index: number;
    at: number;
    reason: string;
    action: Action;
    amount: string;
    withheld: string;
    interest30d: string;
};
export type Entry = {
    file: ProposalFile;
    row: Row;
    signature: string;
};
export declare function impact(file: ProposalFile, action: Action, amount: string): {
    action: Action;
    amount: string;
    withheld: string;
    interest30d: string;
};
export declare function decide(file: ProposalFile, intent: ProposalIntent, action: Action, amount: string, reason: string, entries: Entry[], key: CryptoKey): Promise<Entry>;
export declare function audit(entries: Entry[], key: CryptoKey): Promise<{
    count: number;
    head: string;
}>;
export declare function verifyHistory(entries: Entry[], trusted: CryptoKey, expected: {
    count: number;
    head: string;
}): Promise<{
    count: number;
    head: string;
}>;
export {};
