import { canonical } from "./report-codec.js";
import { authentic } from "./verify-report.js";
import pin from "./report-key.json" with { type: "json" };
import sample from "./proposal-sample.json" with { type: "json" };
import { decimal, units } from "./exit-model.js";
import { poolRequests, poolExposure } from "./pool-exposure.js";
export const exampleIntent = (index = 0) => ({
    mode: "example",
    pool: sample.pool,
    accounts: [...sample.accounts],
    account: sample.accounts[index],
    amount: "10.0000000",
    shockBps: 0,
    aprBps: 1000,
    reference: "",
});
const now = () => Math.floor(Date.now() / 1000);
const encode = (x) => new TextEncoder().encode(x);
const match = (a, b) => canonical(a) === canonical(b);
function ensure(ok, reason) {
    if (!ok)
        throw Error(reason);
}
const validAccount = (x) => typeof x === "string" && /^[GC][A-Z2-7]{55}$/.test(x);
export function normalizeIntent(i) {
    const { mode, pool, accounts, account, amount, shockBps, aprBps, reference } = i;
    ensure(mode === "live" || mode === "example", "Invalid mode");
    ensure(validAccount(pool) &&
        pool.startsWith("C") &&
        Array.isArray(accounts) &&
        accounts.length > 0 &&
        accounts.length <= 10 &&
        accounts.every(validAccount) &&
        new Set(accounts).size === accounts.length &&
        accounts.includes(account), "Invalid market or account");
    if (mode === "example")
        ensure(pool === sample.pool && match(accounts, sample.accounts), "Wrong example");
    ensure(typeof amount === "string" && /^\d{1,12}(?:\.\d{1,7})?$/.test(amount) && units(amount) > 0n, "Invalid amount");
    ensure([shockBps, aprBps].every((x) => Number.isInteger(x) && x >= 0 && x <= 10000), "Invalid basis points");
    ensure(typeof reference === "string" && /^(?:[0-9a-f]{32})?$/.test(reference), "Invalid reference");
    return {
        mode,
        pool,
        accounts: [...accounts],
        account,
        amount: decimal(units(amount)),
        shockBps,
        aprBps,
        reference,
    };
}
export async function observationHash(snapshot) {
    const raw = await crypto.subtle.digest("SHA-256", encode(canonical(snapshot)));
    return Array.from(new Uint8Array(raw), (x) => x.toString(16).padStart(2, "0")).join("");
}
export function proposalResult(intent, book) {
    const aggregate = poolExposure({ ...book, requested: intent.amount });
    const request = poolRequests(book, [{ account: intent.account, requested: intent.amount }]).results[0];
    return {
        request,
        aggregate: aggregate.decision,
        deficit: aggregate.deficit,
        interest30d: decimal((units(request.reduction) * BigInt(intent.aprBps) * 30n) / (365n * 10000n)),
    };
}
export function expiry(mode, at, priceAt) {
    return mode === "example" ? 0 : Math.min(at + 60, priceAt + 900);
}
// A historical replay is never promoted to a current recommendation.
// The trust anchor comes from the installed SDK, never from the document.
export async function inspectProposal(file, expected, issuerKey = pin) {
    const image = JSON.parse(JSON.stringify(file));
    const want = normalizeIntent(expected);
    const { proposal: p, snapshot: s } = image;
    ensure(p?.kind === "credit-proposal-v1" &&
        p.policy === "splitproof-account-v1" &&
        p.network === "public" &&
        p.advisoryOnly === true &&
        p.poolCalled === false, "Wrong proposal policy");
    ensure(await authentic(p, issuerKey), "Issuer signature invalid");
    ensure(match(want, p.intent), "Unexpected request or cohort");
    ensure(s.kind === "blend-screen-v1" &&
        s.network === "public" &&
        s.pool === want.pool &&
        match(s.accounts, want.accounts) &&
        s.ledger === p.ledger &&
        s.at === p.observedAt &&
        (await observationHash(s)) === p.snapshotHash, "Observation mismatch");
    ensure(p.book.shockBps === want.shockBps &&
        p.book.positions.every((pos) => want.accounts.includes(pos.account)) &&
        match(p.result, proposalResult(want, p.book)), "Calculation mismatch");
    ensure([p.issuedAt, p.ledger, s.at, p.priceAt].every((x) => Number.isSafeInteger(x) && x > 0) &&
        p.priceAt <= s.at + 5 &&
        s.at - p.priceAt < 900 &&
        p.issuedAt >= s.at - 5 &&
        p.expiresAt === expiry(want.mode, s.at, p.priceAt), "Invalid observation time");
    const time = now();
    ensure(p.issuedAt <= time + 5 && s.at <= time + 5, "Future proposal");
    if (want.mode === "live")
        ensure(p.issuedAt < p.expiresAt, "Invalid expiry");
    const state = want.mode === "example" ? "EXAMPLE" : time >= p.expiresAt ? "EXPIRED" : "CURRENT";
    return { state, verified: true, advisoryOnly: true, file: image };
}
export const verifyProposal = (file, expected) => inspectProposal(file, expected);
export function proposalQuery(input) {
    const i = normalizeIntent(input);
    const params = new URLSearchParams({
        mode: i.mode,
        pool: i.pool,
        accounts: i.accounts.join(","),
        borrower: i.account,
        amount: i.amount,
        shockBps: String(i.shockBps),
        aprBps: String(i.aprBps),
    });
    if (i.reference)
        params.set("reference", i.reference);
    return params;
}
export async function fetchProposal(input) {
    const expected = normalizeIntent(input);
    const res = await fetch("https://splitproof.cc/api/proposals?" + proposalQuery(expected), {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
    });
    if (!res.ok)
        throw Error("Proposal unavailable (" + res.status + ")");
    const checked = await verifyProposal(await res.json(), expected);
    if (checked.state === "EXPIRED")
        throw Error("Expired proposal");
    return checked;
}
const reviewBytes = (body) => encode("splitproof.cc/curator-review/v1\n" + canonical(body));
/** Accept a caller-controlled, non-exportable Ed25519 key. No private key is sent. */
export async function signReview(file, intent, privateKey) {
    const v = await verifyProposal(file, intent);
    ensure(v.state !== "EXPIRED", "Expired proposal");
    const body = {
        kind: "curator-review-v1",
        action: "REVIEWED_ONLY",
        proposalHash: await observationHash(v.file.proposal),
        reviewedAt: now(),
    };
    ensure(v.state === "EXAMPLE" || body.reviewedAt < v.file.proposal.expiresAt, "Expired proposal");
    const sig = await crypto.subtle.sign("Ed25519", privateKey, reviewBytes(body));
    return { ...body, signature: btoa(String.fromCharCode(...new Uint8Array(sig))) };
}
export async function verifyReview(file, intent, receipt, expectedPublicKey) {
    const copy = JSON.parse(JSON.stringify(receipt));
    const { signature, ...body } = copy;
    const v = await verifyProposal(file, intent);
    const p = v.file.proposal;
    ensure(body.kind === "curator-review-v1" &&
        body.action === "REVIEWED_ONLY" &&
        body.proposalHash === (await observationHash(p)), "Wrong proposal for review");
    ensure(Number.isSafeInteger(body.reviewedAt) &&
        body.reviewedAt >= p.issuedAt - 5 &&
        body.reviewedAt <= now() + 5 &&
        (v.state === "EXAMPLE" || body.reviewedAt < p.expiresAt), "Invalid review time");
    const sig = Uint8Array.from(atob(signature), (s) => s.charCodeAt(0));
    ensure(await crypto.subtle.verify("Ed25519", expectedPublicKey, sig, reviewBytes(body)), "Reviewer signature invalid");
    return { ...v, reviewed: true };
}
