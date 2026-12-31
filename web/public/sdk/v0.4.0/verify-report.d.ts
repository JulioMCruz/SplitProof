export declare function authentic(report: Record<string, unknown>, expected?: {
    algorithm: string;
    keyId: string;
    spki: string;
}): Promise<boolean>;
