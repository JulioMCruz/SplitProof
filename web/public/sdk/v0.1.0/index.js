import { authentic } from "./verify-report.js";
import { catalog, clock, decimal, hold, scale, sizes, units, validCoverage, validStudy } from "./exit-model.js";
const endpoint = "https://splitproof.cc/api/markets";
const assets = Object.freeze(catalog.map(stock => stock.symbol));
function amount(input, zeroAllowed = false) {
    if (typeof input !== "string" && typeof input !== "number")
        throw new TypeError("Invalid USD amount");
    // Small numeric literals stringify using exponent notation. Never round a caller's debt down.
    const value = typeof input === "number" && input > 0 && input < 0.000001
        && Number(input.toFixed(7)) === input ? input.toFixed(7) : String(input);
    if (!/^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(value))
        throw new RangeError("Use USD with at most seven decimals");
    const n = units(value);
    if (!zeroAllowed && !n)
        throw new RangeError("Loan must be positive");
    return n;
}
function validate(input) {
    const { asset, collateralUSD, requestedLoan, existingDebt = 0 } = input;
    if (!assets.includes(asset) || !sizes.includes(collateralUSD))
        throw new RangeError("Unknown ticker or collateral size");
    return { asset, collateralUSD, loan: amount(requestedLoan), debt: amount(existingDebt, true) };
}
async function load(query) {
    const res = await fetch(endpoint + query, {
        signal: AbortSignal.timeout(query ? 15000 : 45000), redirect: "error", cache: "no-store",
    });
    if (!res.ok)
        throw new Error("Unavailable market report");
    return res.json();
}
async function checked(candidate, expected) {
    try {
        // Only evaluate the exact data that was checked, even if the caller mutates its object.
        const r = structuredClone(candidate);
        if (!r || r.advisoryOnly !== true || ![r.started, r.completed, r.issuedAt].every(t => Number.isSafeInteger(t) && t > 0)
            || r.started > r.completed || r.completed > r.issuedAt || !await authentic(r))
            return null;
        if (expected === "listing-v1")
            return r.kind === expected && validCoverage(r) ? r : null;
        if (r.kind !== "exit-v1" || !validStudy(r, expected))
            return null;
        if (r.reason !== null && (typeof r.reason !== "string" || !r.reason))
            return null;
        if (!r.reason && (!r.ref || r.ref.halted !== false || r.sales.some(s => !Number.isSafeInteger(s.at))))
            return null;
        return r;
    }
    catch {
        return null;
    }
}
/** Verify a saved exit report. Signature and schema only. Evaluate separately for freshness. */
async function verify(report, asset) {
    return assets.includes(asset) && (await checked(report, asset)) !== null;
}
/** Read the signed, five-minute mainnet listing screen for the two monitored pools. */
async function coverage() {
    const doc = await checked(await load(""), "listing-v1");
    const now = clock();
    if (doc?.kind !== "listing-v1" || doc.issuedAt > now || now - doc.started >= 300
        || doc.pools.some(p => !p.ledger || !p.oracle || !p.reserves.length)) {
        throw new Error("Incomplete, invalid or stale coverage");
    }
    return doc;
}
async function assess(input, mode, supplied) {
    const { asset, collateralUSD, loan, debt } = validate(input);
    const base = {
        mode, advisoryOnly: true, asset, collateralUSD, requestedLoan: decimal(loan), existingDebt: decimal(debt),
        decision: "HOLD", reason: "SOURCE_UNAVAILABLE", verified: false, quotedUSDC: null,
        maximumCredit: null, availableCredit: null, observedAt: null, expiresAt: null, report: null,
    };
    let candidate = supplied;
    if (mode === "live" && supplied === undefined) {
        try {
            candidate = await load("?asset=" + encodeURIComponent(asset));
        }
        catch {
            return base;
        }
    }
    const report = await checked(candidate, asset);
    if (report?.kind !== "exit-v1")
        return { ...base, reason: "INVALID_REPORT" };
    const now = mode === "live" ? clock() : report.issuedAt;
    const expiresAt = Math.min(report.started + 60, (report.ref?.at ?? report.started) + 300);
    const signed = { ...base, verified: true, observedAt: report.started, expiresAt, report };
    if (report.issuedAt > now)
        return { ...signed, reason: "FUTURE_REPORT" };
    if (now >= expiresAt)
        return { ...signed, reason: "EXPIRED" };
    if (report.reason || hold(report.ref, report.count, now))
        return { ...signed, reason: "REFERENCE_HOLD" };
    const sale = report.sales.find(s => s.usd === collateralUSD);
    if (sale.state !== "route" || !sale.out) {
        return { ...signed, reason: sale.state === "no-route" ? "NO_ROUTE" : "ROUTE_UNAVAILABLE" };
    }
    const quoted = units(sale.out);
    const ltv = BigInt(collateralUSD) * scale * 7n / 10n;
    const exit = quoted * 9n / 10n;
    const limit = exit < ltv ? exit : ltv;
    const available = limit > debt ? limit - debt : 0n;
    const pass = loan <= available;
    return {
        ...signed, quotedUSDC: decimal(quoted), maximumCredit: decimal(limit), availableCredit: decimal(available),
        decision: pass ? "PASS" : "REJECT",
        reason: pass ? "WITHIN_LIMIT" : exit < ltv ? "INSUFFICIENT_EXIT_LIQUIDITY" : "LTV_LIMIT",
    };
}
/** Read-only advisory checks. No wallet, transaction, signing key or RPC write. */
export const SplitProof = Object.freeze({
    assets, verify, coverage,
    evaluate: (input, report) => assess(input, "live", report),
    /** Inspect a saved observation at issuance time. Never use a replay for new credit. */
    replay: (input, report) => assess(input, "replay", report),
});
