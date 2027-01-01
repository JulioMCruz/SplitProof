import { type ProposalFile } from "./proposal.ts";
export declare const underwriteWasm = "b577b3ec71e203f62e14b333c0edd75b0af4ba3059ccbcff87e1572d4945a5ac";
export declare const ticketWasm = "b7d6593d87ff25b1658fe03fcf0aa2e75d2f64da0853f7ace678fa0f7d5fa370";
export declare const ticketIntent: (terms: string) => {
    mode: "example" | "live";
    pool: string;
    accounts: string[];
    account: string;
    amount: string;
    aprBps: number;
    shockBps: number;
    reference: string;
};
export type TestTicket = {
    network: "testnet";
    terms: string;
    proposal: string;
    maximum: string;
    signature: string;
    file: ProposalFile;
};
export declare function ticketBytes(terms: string, proposal: string, n: bigint): Uint8Array<ArrayBuffer>;
export declare function checkTicket(t: TestTicket, expectedTerms: string): Promise<bigint>;
