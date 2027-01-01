export type PoolExposure = {
    positions: {
        account: string;
        xlm: string;
        debt: string;
        quote: string;
    }[];
    together: string;
    xlmPrice: string;
    usdcPrice: string;
    collateralFactor: number;
    liabilityFactor: number;
    shockBps: number;
    requested: string;
};
export declare function poolExposure(input: PoolExposure): {
    flagged: number;
    accounts: {
        account: string;
        limit: string;
        shortfall: string;
    }[];
    advisoryOnly: true;
    positions: number;
    separate: string;
    together: string;
    xlm: string;
    nominal: string;
    debt: string;
    exit: string;
    valuation: string;
    limit: string;
    room: string;
    deficit: string;
    constraint: string;
    decision: string;
    requested: string;
    shockBps: number;
};
export type PoolRequest = {
    account: string;
    requested: string;
};
export type PoolBook = Omit<PoolExposure, "requested">;
/** Ordered all-or-nothing requests against a single observation. A rejected
 * request consumes nothing. A smaller counteroffer must be submitted explicitly.
 * No state persists between calls. Inputs and outputs are advisory only. */
export declare function poolRequests(book: PoolBook, requests: readonly PoolRequest[]): {
    advisoryOnly: true;
    results: {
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
    }[];
    sharedRemaining: string;
};
