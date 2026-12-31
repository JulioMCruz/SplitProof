export declare const cashIssuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export declare const sizes: number[];
export declare const scale = 10000000n;
export declare const catalog: {
    symbol: string;
    name: string;
    stellar: string;
    origin: string;
}[];
export declare const pools: string[];
export type Reference = {
    bid: string;
    share: string;
    at: number;
    halted: boolean;
};
export type Qty = {
    now: string;
    next: string;
    effective: number;
};
export type Route = {
    state: "route" | "no-route" | "unavailable";
    out: string | null;
    via: string[];
};
export type Sale = Route & {
    usd: number;
    units: string;
    at: number;
};
export type FeedCheck = {
    id: string;
    ledger: number;
    state: "returned" | "104" | "none" | "unavailable";
    time: number | null;
};
export type PoolCheck = {
    id: string;
    ledger: number;
    oracle: string;
    reserves: string[];
};
export type Screen = {
    symbol: string;
    id: string;
    ref: Reference | null;
    count: Qty | null;
    registry: string;
    level: string;
    contracts: number | null;
    amms: number | null;
    balance: string | null;
    feeds: FeedCheck[];
};
export type Coverage = {
    kind: "listing-v1";
    network: "public";
    advisoryOnly: true;
    started: number;
    completed: number;
    pools: PoolCheck[];
    controls: FeedCheck[];
    rows: Screen[];
};
export type Study = {
    pair?: Sale;
    kind: "exit-v1";
    network: "public";
    advisoryOnly: true;
    symbol: string;
    id: string;
    started: number;
    completed: number;
    ref: Reference | null;
    count: Qty | null;
    reason: string | null;
    sales: Sale[];
};
export declare const clock: () => number;
export declare function units(text: string): bigint;
export declare function decimal(n: bigint): string;
export declare function hold(ref: Reference | null, count: Qty | null, t: number): "Invalid share count." | "No matching reference and share count." | "Reference outside the five-minute window." | "Share change pending. Review the effective time." | "Token bid and adjusted share bid differ by more than 25 bp or are invalid." | "Trading paused at the reference source." | null;
export declare function quantity(usd: number, bid: string): string;
export declare function routeQuery(symbol: string, amount: string): string;
type Hop = {
    asset_type: string;
    asset_code?: string;
    asset_issuer?: string;
};
type Path = {
    source_asset_code: string;
    source_asset_issuer: string;
    source_amount: string;
    destination_asset_code: string;
    destination_asset_issuer: string;
    destination_amount: string;
    path: Hop[];
};
export declare function bestRoute(rows: Path[], symbol: string, amount: string): Route;
export declare function recovery(sale: Sale, ltv: number): {
    debt: number;
    shortfall: number;
    percent: number;
} | null;
export declare function validStudy(r: Study, symbol: string): boolean;
export declare function validCoverage(r: Coverage): boolean;
export {};
