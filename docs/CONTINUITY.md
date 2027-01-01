# Start here before repeating a trial

[Default and buyer economics](WORKOUT.md) adds a separate testnet comparison. Run `node verify.mjs --workout` first. C opts into a contract-owned position at draw. A keeper settles after maturity with no new borrower signature. The direct control uses a real auction on a second test pool. The slider is a local replay outside the recorded fill. Build the recovery variant with `--features recovery` only. The original 23 receipts and their default build remain distinct. The 59-second film predates both.

[Funded B and C](FUNDED.md) has 23 testnet receipts at ledgers 6,550,267–6,550,290. Run `node verify.mjs --funded` before creating any more testnet accounts. Both orders closed. The earlier eight-call quote test remains independent. The 59-second pitch predates this proof.

[No-admin desk and WASM equivalence](ADVISORY.md) are in SDK 0.11.0. Use `node verify.mjs --offline` before repeating any experiment. The original testnet stage has settled. Its preview requires active terms. Reproduce the original certification locally with the shipped binary. Do not count 10,001 local previews as network transactions.

[B and the direct mainnet check](DIRECT.md) have a separate command, `node verify.mjs --joint-depth`. Replay the eight recorded transactions before considering a new deployment. The two-provider observation at ledger 66,296,302 is historical. For a new public observation run `node read-live.mjs` in the installed credit desk.

Compare the checked-out revision with [release.json](https://splitproof.cc/release.json). A new deployment can change the interface without changing a historical receipt. Keep separate manifests and identify the deployed program by hash.

| Question | Existing evidence | When to rerun |
|---|---|---|
| Do splits, dividends and stale or missing reports affect lending? | [Splits](SPLITS.md), [late](LATE-REPORT.md), [missing](MISSING-REPORT.md), [recovery](MAINNET-RECOVERY.md) | New feed, action type or policy |
| Did the QQQ pilot recover? | [History](QQQ-HISTORY.md), [cycle](QQQ-CYCLE.md), [debt](QQQ-DEBT.md), [pool](QQQ-POOL.md) | New session or changed eligibility rule |
| Are quotes enough for both borrowers? | [Exit depth](DEPTH.md), [joint settlement](JOINT.md), [first settlement](SETTLEMENT.md) | New lot, market or route |
| Who actually paid? | [Matched auctions](COMMITMENTS.md), [renewal](RENEWAL.md), [expiry and recovery](AFTER-EXPIRY.md) | Different auction condition or contract build |
| Can a curator read existing pools? | [Pool reader](POOLS.md), [SDK](../sdk/README.md) | New ledger, new asset mix or another factory |
| Does Soroban recalculate the ceiling? | [Third market](UNDERWRITE.md), same signed order at 38.01% and 38.00% | Run `node verify.mjs` at the root. Rebuild for changed policy or a different book. |
| Can the installed SDK authorize a testnet payment? | [Credit desk](../integrations/credit-desk), second market and [11 receipts](../web/public/credit-desk.json) | Verify with `npm run verify:ticket -- --sdk`. Redeploy only for a change in execution. |
| Can a signed proposal pay twice? | [Testnet execution and curator history](TICKETS.md) · 11 receipts | Use `npm run verify:ticket` in web. Only deploy again for a changed contract or scenario. Retain the independent log key and checkpoint. |
| Can an integrator verify the recommendation? | [Signed account API](PROPOSALS.md), SDK 0.11.0, GET /api/proposals | Replay a saved bundle before requesting another live sample. Demo review keys are temporary. Acknowledgement is not authorization. |
| Can A borrow 10 USDC? | [Account screen](REQUESTS.md), [48 requests](requests.csv) and SDK 0.7.0 | New borrower, observation or decision rule. Reuse the two snapshots for regressions |
| Can a reader impose a pause? | [Local test](../contracts/committed/tests/market.rs) and [scope](REQUESTS.md) | Different role, admin authorization or pool implementation |
| Would the policy have paused YieldBlox? | [Incident](https://splitproof.cc/incident.html) and `npm run verify:incident` in web | An archived bid or a new policy. Volume alone cannot prove avoided loss. |

Prefer an offline replay first. Use online verification to check existing hashes against Horizon. A new testnet run is useful when it changes one condition. Store the new receipts without overwriting the previous case. Keep testnet assets, mainnet observations, simulated shocks and demand for the product separate.

Known boundaries include one administrator for the two signing jobs, public RPC availability, unposted interest, unsupported collateral mixes, controlled test accounts and the lack of a guaranteed buyer on mainnet. A borrower who cannot pay and an absent liquidator can still leave escrow locked. No claim of mainnet installation or adoption is made.
