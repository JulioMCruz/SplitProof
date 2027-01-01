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
export declare function creditTradeoff(x: Tradeoff): {
    readonly advisoryOnly: true;
    readonly creditReduction: string;
    readonly foregoneInterest: string;
    readonly expectedReduction: string;
    readonly net: string;
    readonly breakEvenBps: number | null;
    readonly outcome: "EVEN" | "FAVOR_CAP" | "FAVOR_STANDARD";
};
