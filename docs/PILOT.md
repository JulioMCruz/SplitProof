# SplitProof · Curator reports and five-session observation

[Position replay](https://splitproof.cc/operators.html?asset=QQQ#qqq) · [Signed pilot status](https://splitproof.cc/api/pilot) · [Signed daily log](https://splitproof.cc/api/pilot?day=2026-12-31) · [Pinned public key](../web/src/report-key.json)

## What the report measures

We selected the largest market by borrowed USD per ticker in the [saved sample](../web/src/market-snapshot.json) for QQQ, NVDA and SPY. We took the largest outstanding borrow-share position in each of those markets from [Morpho's borrow positions](https://docs.morpho.org/api/blue/get-blue-market-borrow-positions/). These are three deliberately selected examples. The saved balances cannot measure aggregate risk, real losses or adoption.

The collector checks chain 4663, market ID, exact collateral contract, complete position pagination, total borrow shares, token decimals, currency and matching position/state blocks. It reads the market oracle, token multiplier and block hash at that same block. It keeps no borrower addresses. The recorded balances are public and can still be matched to a position by an observer. The [snapshot](../web/src/morpho-cases.json) stores raw integer units. Debt uses [Morpho's conversion](https://github.com/morpho-org/morpho-blue/blob/main/src/libraries/SharesMathLib.sol), rounded up, on stored totals excluding unaccrued interest. The oracle already prices one collateral token. Multiplying its price by the multiplier again would double count it.

We assume USDG at par and model a 70% LTV and a $50,000 incremental request. This is independent of each Morpho market's real liquidation threshold, collateral limits and liquidity. The simulated stale valuation multiplies token value by eight. The share check compares a hypothetical eightfold origin count against an unchanged registry. No such incident is asserted for these accounts. The current estimate uses Stellar testnet, rounds collateral down to seven decimals and debt up to cents, and withholds estimates at 300 seconds of price age.

## Reproduce and verify

Use Node 22.18+ from the web directory after npm ci. For independent verification, obtain the expected public key from a trusted copy of the repository before downloading reports. The SHA-256 fingerprint of the DER public key for this deployment is `80e1200026c8d2beda43d7710895b41fa0df5a556969fbb43f070221f3bd62dc`.

```sh
npm run --silent capture:positions > fresh-positions.json
curl -fsS 'https://splitproof.cc/api/risk?asset=QQQ&case=morpho' -o signed.json
node verify-report.mjs signed.json QQQ
curl -fsS 'https://splitproof.cc/api/pilot' -o pilot.json
node verify-report.mjs pilot.json
```

The collector reads a new block each time. For risk reports, exit 0 confirms a signed current example, 2 a signed hold or expired observation, and 1 an error. Signatures cover all fields except signature itself with the domain prefix and deterministic encoding in [report-codec.ts](../web/src/report-codec.ts). Check the requested symbol, scenario, expiry and inputs separately. Invalid signatures or unavailable responses must never be used for a quote. The signature identifies the SplitProof service. It does not prove a market fact, independent adoption or permission to lend. The local widget export is unsigned. The public reference endpoint accepts 47 tickers. The Morpho mode accepts three.

## Observation plan

Vercel Cron calls the protected read-only sampler once a minute during the [US core trading session](https://www.nyse.com/markets/hours-calendars). The calendar gate admits only Dec 31, 2026 and Jan 4–7, 2027 from 14:30 to 20:59 UTC inclusive. The Dec 30 preflight is separate. No slot is backfilled. No customer balances or wallet signatures are requested. Storage uses private Vercel Blob, create-only minute checkpoints and duplicate suppression. Remove the two pilot cron entries after the run to avoid future empty invocations. Other schedules serve the product.

For each of 1,950 minutes, the sampler reads three current quotes and three Morpho oracle values from a common latest block. Values use different oracles and markets. USDG parity and oracle latency can explain discrepancies. A recent block does not guarantee a recent underlying price. Metrics cover completed minutes only. Missing intervals and read errors remain in the availability denominator. Price error in basis points and the share of holds within 50 basis points use only pairs with both prices. In-band holds are a proxy for potential false positives. Pending splits or expired prices can justify them. A request above reference is counted only if the model accommodates the increase and the reference model would not. Recovery timing measures consecutive hold-to-estimate transitions in one-minute increments. Gaps interrupt timing. Unresolved events and interrupted runs are listed separately.

The pilot is self-operated, carries no real funds and never calls a lending pool. A healthy preflight does not count as a completed market session.

## Verify the Dec 31 close

Open the [first session](https://splitproof.cc/operators.html#pilot-panel) or run `npm run verify:session` in web with Node 24. The dashboard and CLI verify the Ed25519 signature against the repository key and recompute the metrics from completed minutes. A live snapshot excludes the unfinished minute. Check the issue time before using it.

At 21:02 UTC on Dec 31 the authenticated sampler starts trying to save a write-once signed close in private Blob storage. It retries until 21:59 UTC. Download and verify it independently.

```sh
curl -fsS 'https://splitproof.cc/api/pilot?day=2026-12-31' -o /tmp/dec31.json
npm run verify:session -- /tmp/dec31.json --require-close
```

The flag rejects interim snapshots. A signed close can still contain gaps. Check reads, errors, paired observations and availability for each asset. A signature establishes origin and integrity. It cannot establish feed accuracy or independent adoption.

## Sampling continuity

On Dec 31 the first minute persisted, then repeated HTTP 503s left a gap. We retired the shared conditional overwrite during the session. Each tick now samples first and creates an immutable, minute-specific checkpoint with bounded retries of that same measurement. Readers merge concurrent checkpoints with the original log. No missing slots are reconstructed. The latest 60 completed minutes (or fewer at open) and the consecutive capture count measure recording continuity. A hold or read error counts as a recorded minute but never as eligible credit. The full-session denominator still includes missed minutes.

The first recovered sample was minute 84, at 15:54 UTC. Minutes 1–83 remain missing. The public [monitor](https://splitproof.cc/operators.html#pilot-panel) warns on two or more consecutive missed minutes. From `web`, run `npm run verify:session` to recompute every metric from the signed log. Add `-- --require-hour` to require a fresh snapshot or signed close with at least 60 consecutive completed captures. This tests sampler continuity only. Report eligibility, hold counts and price errors separately.

## First recovered hour

The [signed checkpoint](../web/public/observations/pilot-signed.json) at 16:54:27 UTC covers completed minutes 0–143. Minute 0 succeeded and minutes 1–83 were missed. All 60 minutes from 15:54 through 16:53 were recorded. Of these, 59 allowed a QQQ estimate. At 15:55 UTC price age triggered a hold, which cleared at 15:56. Session eligibility remains 60/144 (41.667%). The 61 paired observations had 13.52 basis points mean absolute difference to the external reference. No missing slot was filled. This interim record is separate from the session close.

From web, run `node verify-session.mjs public/observations/pilot-signed.json` to check the signature and totals offline. The CI test in `src/exit-window.test.ts` checks the exact counts and rejects a modified log.
