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
