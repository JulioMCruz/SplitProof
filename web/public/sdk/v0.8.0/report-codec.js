// JSON wire format v1. Object keys in UTF-16 order, arrays in source order.
export function canonical(value) {
    if (Array.isArray(value))
        return "[" + value.map(canonical).join(",") + "]";
    if (value !== null && typeof value === "object") {
        const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
        return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
    }
    if (value === undefined || typeof value === "bigint" || (typeof value === "number" && !Number.isFinite(value)))
        throw Error("Unsupported wire value");
    return JSON.stringify(value);
}
export const message = (payload) => new TextEncoder().encode("splitproof.cc/report/v1\n" + canonical(payload));
