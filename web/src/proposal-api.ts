import { capturePool, validateInput, replayPool, type Observation } from "./pool-reader.ts";
import { seal } from "./sign-report.ts";
import {
  exampleIntent,
  normalizeIntent,
  observationHash,
  proposalResult,
  expiry,
  type ProposalBody,
  type ProposalIntent,
} from "../../sdk/src/proposal.ts";
import saved from "../public/pools/screen-CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO.json" with { type: "json" };

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const fields = new Set(["mode", "pool", "accounts", "borrower", "amount", "aprBps", "shockBps", "reference"]);
const time = () => Math.floor(Date.now() / 1000);
export function parseIntent(url: string) {
  const q = new URL(url).searchParams;
  if (url.length > 2000 || [...q.keys()].some((k) => !fields.has(k) || q.getAll(k).length !== 1))
    throw Error();
  const bps = (k: string, n: number) => {
    const v = q.get(k);
    if (v === null) return n;
    if (!/^\d{1,5}$/.test(v)) throw Error();
    return Number(v);
  };
  const base = exampleIntent();
  const pool = q.get("pool") ?? base.pool;
  if (pool !== base.pool && !q.has("accounts")) throw Error();
  const accounts = q.get("accounts")?.split(",") ?? base.accounts;
  validateInput(pool, accounts);
  const who = q.get("borrower") ?? "";
  const account = /^[A-J]$/.test(who) ? accounts[who.charCodeAt(0) - 65] : who;
  const mode = q.get("mode");
  if (mode !== "example" && mode !== "live") throw Error();
  return normalizeIntent({
    mode,
    pool,
    accounts,
    account,
    amount: q.get("amount") ?? "",
    aprBps: bps("aprBps", 1000),
    shockBps: bps("shockBps", 0),
    reference: q.get("reference") ?? "",
  });
}

// Only coalesce identical requests for public ledger data. Recompute each amount and reference.
const pending = new Map<string, Promise<Observation>>();
async function live(pool: string, accounts: string[]) {
  const id = [pool, ...accounts].join(",");
  const found = pending.get(id);
  if (found) return found;
  if (pending.size >= 6) throw Error("Busy");
  const task = capturePool(pool, accounts).finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}
export async function buildProposal(i: ProposalIntent, read = live) {
  const data = i.mode === "example" ? (saved as Observation) : await read(i.pool, i.accounts);
  if (data.pool !== i.pool || data.accounts.join(",") !== i.accounts.join(","))
    throw Error("Unexpected source");
  const r = replayPool(data, i.shockBps, i.amount);
  if (!r.book || !r.prices || !r.book.positions.some((p) => p.account === i.account)) return null;
  const { requested: _, ...book } = r.book;
  const payload: ProposalBody = {
    kind: "credit-proposal-v1",
    policy: "splitproof-account-v1",
    network: "public",
    advisoryOnly: true,
    poolCalled: false,
    intent: i,
    ledger: data.ledger,
    observedAt: data.at,
    priceAt: r.prices.at,
    expiresAt: expiry(i.mode, data.at, r.prices.at),
    snapshotHash: await observationHash(data),
    book,
    result: proposalResult(i, book),
  };
  if (i.mode === "live" && (time() >= payload.expiresAt || data.at > time() + 5)) throw Error("Stale source");
  return { payload, snapshot: data };
}
function fail(code: string, status: number) {
  return Response.json(
    { error: code, advisoryOnly: true, poolCalled: false, proposal: null },
    { status, headers },
  );
}
export async function proposals(req: Request) {
  if (req.method !== "GET") return fail("GET_ONLY", 405);
  let i;
  try {
    i = parseIntent(req.url);
  } catch {
    return fail("INVALID_REQUEST", 400);
  }
  try {
    const record = await buildProposal(i);
    if (!record) return fail("NO_ELIGIBLE_SCREEN", 422);
    const proposal = seal(record.payload);
    if (i.mode === "live" && proposal.issuedAt >= proposal.expiresAt) return fail("STALE_OBSERVATION", 503);
    return Response.json({ proposal, snapshot: record.snapshot }, { headers });
  } catch {
    return fail("PROPOSAL_UNAVAILABLE", 503);
  }
}
