import { poolRequests } from "../../sdk/src/pool-exposure.ts";
import { replayPool, type Observation } from "./pool-reader.ts";
import { decimal, units } from "./exit-model.ts";

export type RequestTerms = { account: string; requested: string; shockBps: number; aprBps: number };
export function review(snapshot: Observation, terms: RequestTerms) {
  const { account, requested, shockBps, aprBps } = terms;
  if (!Number.isInteger(aprBps) || aprBps < 0 || aprBps > 10000) throw Error("Invalid annual rate");
  const r = replayPool(snapshot, shockBps, requested);
  if (!r.book || !r.model || !r.prices) throw Error(r.reason || "No eligible observation");
  const request = poolRequests(r.book, [{ account, requested }]).results[0];
  const pos = r.positions.find((p) => p.account === account)!;
  const reduced = units(request.reduction);
  // Simple interest on the difference between the request and the modeled counteroffer.
  const interest = (reduced * BigInt(aprBps) * 30n) / (365n * 10000n);
  return {
    policy: "splitproof-account-v1",
    advisoryOnly: true,
    pool: snapshot.pool,
    ledger: snapshot.ledger,
    observedAt: snapshot.at,
    oracleAgeSeconds: snapshot.at - r.prices.at,
    admin: r.admin,
    checked: snapshot.accounts.length,
    eligible: r.positions.length,
    excluded: r.excluded,
    debt: pos.debt,
    accountLimit: r.model.accounts.find((a) => a.account === account)!.limit,
    aggregate: r.model.decision,
    deficit: r.model.deficit,
    shockBps,
    request,
    interest: { aprBps, days: 30, grossForegone: decimal(interest) },
    next:
      request.decision === "HOLD"
        ? "Resolve all deficits, then refresh positions and exit quotes."
        : request.decision === "LIMIT"
          ? "Check a smaller amount against a fresh observation."
          : "Refresh positions and verify a funded exit before lending.",
  };
}
export function verifyReport(
  snapshot: Observation & { scenario?: unknown; review?: ReturnType<typeof review> },
) {
  const terms = snapshot.review;
  const scenario = snapshot.scenario as { shockBps: number; requested: string } | undefined;
  const replay = replayPool(snapshot, scenario?.shockBps, scenario?.requested);
  if (snapshot.scenario !== undefined && JSON.stringify(replay.model) !== JSON.stringify(snapshot.scenario))
    throw Error("Scenario mismatch");
  if (terms !== undefined) {
    if (!scenario) throw Error("Missing aggregate scenario");
    const report = review(snapshot, {
      account: terms.request.account,
      requested: scenario.requested,
      shockBps: scenario.shockBps,
      aprBps: terms.interest.aprBps,
    });
    if (JSON.stringify(report) !== JSON.stringify(terms)) throw Error("Account review mismatch");
  }
  return replay;
}
// Each request is an independent counterfactual. Sequential orders use poolRequests in one call.
export function matrix(observations: Observation[]) {
  return observations.flatMap((s) =>
    [0, 3900].flatMap((shockBps) => {
      const r = replayPool(s, shockBps);
      if (!r.book) throw Error("Incomplete scenario data");
      return r.positions.flatMap((p, i) =>
        ["1", "5", "10", "20"].map((requested) => {
          const decision = poolRequests(r.book!, [{ account: p.account, requested }]).results[0];
          const group =
            decision.decision === "HOLD"
              ? "HOLD"
              : units(requested) > units(decision.sharedRoom)
                ? "LIMIT"
                : "WITHIN_SCREEN";
          const groupAmount =
            units(requested) < units(decision.sharedRoom) ? units(requested) : units(decision.sharedRoom);
          return {
            ledger: s.ledger,
            shockBps,
            borrower: String.fromCharCode(65 + i),
            account: p.account,
            requested,
            group,
            decision: decision.decision,
            proposed: decision.proposed,
            extraRestricted: decimal(groupAmount - units(decision.proposed)),
          };
        }),
      );
    }),
  );
}
export function toCsv(data: ReturnType<typeof matrix>) {
  return (
    [Object.keys(data[0]).join(","), ...data.map((row) => Object.values(row).join(","))].join("\n") + "\n"
  );
}
