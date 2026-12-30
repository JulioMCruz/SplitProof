# QQQ historical validation

The [interactive replay](../web/history.html) asks two different questions. Was the recorded quote close to the market? Would a late share count have been withheld? The answer to the first depends on the price source even when the share count is exactly right.

## Market replay, Dec 28–30, 2026

We replayed 48 hours from 19:30 UTC on Dec 28 to 19:30 UTC on Dec 30. The [frozen data](../web/src/qqq-history.json) include 48 QQQ count confirmations and 55 signed-feed posts on Stellar testnet, including one of each before the window. Every count matched the effective multiplier. The 103 transaction hashes are distinct. There were no share-count changes during these 48 hours.

[Yahoo Finance's QQQ one-minute series](https://query1.finance.yahoo.com/v8/finance/chart/QQQ?period1=1798486200&period2=1798659000&interval=1m&includePrePost=false&events=div%2Csplits) provides 780 regular-session closes. For a minute labelled t, the close is compared at t + 60 seconds with the latest count and signed price already included in a ledger. Prices and counts become usable at ledger close, never retroactively at the earlier source timestamp. The price age is measured from the signed price timestamp. Share count age starts at confirmation.

The candidate token value is the testnet share price times the reported multiplier, truncated to seven decimals. The independent market reference is the unadjusted close times the effective on-chain multiplier. Market prices are stored in millionths of a dollar, signed prices in ten-millionths, multipliers in units of 10⁻¹⁸. The signed gap in basis points is 10,000 × (candidate / reference − 1). Error summaries use absolute gaps on available observations. The 95th percentile uses the nearest rank.

| Count limit | Price limit | Fresh seconds / 172,800 | Market minutes served | Mean absolute gap | False pauses / 739 | Gaps missed / 41 |
|---|---|---:|---:|---:|---:|---:|
| 60 s | 24 h | 2,867 | 11 | 0.057% | 728 | 0 |
| 1 h | 24 h | 166,636 | 700 | 0.153% | 80 | 41 |
| 6 h | 24 h | 172,800 | 780 | 0.143% | 0 | 41 |
| 24 h | 24 h | 172,800 | 780 | 0.143% | 0 | 41 |
| 6 h | 30 min | 88,276 | 376 | 0.114% | 373 | 10 |

The six-hour count and 24-hour price limits come from [the listing script](../scripts/live.sh). The mean absolute gap was $0.967 per token, the 95th percentile was 0.509%, and the peak was 0.752% at 16:15 UTC on Dec 30. That minute used [this count](https://stellar.expert/explorer/testnet/tx/d5cfd78670946664b3f64680ee5932610dff1184ab14da9c032501f7710dadde) and [this price](https://stellar.expert/explorer/testnet/tx/6bc50bc62b169febf071c2e744e643815aa5457c0a7c166e8129aff193648695). The signed price was about 52 minutes old.

**Interpretation.** An observation above the chosen 0.50% diagnostic tolerance is labelled out of band. A false positive is an in-band observation that the candidate rule would pause. A miss is an out-of-band observation that remains available. These labels depend on the reference and tolerance. At 0.25%, 129 observations fall outside the band. At 1%, none do. The tolerance is an analytical choice, not an existing oracle rule. An old bid and a fresh market close can differ for reasons that include trade timing, spread and vendor differences. Consecutive minutes are correlated. These are not 41 independent incidents.

Availability measures seconds when both freshness checks would pass, including nights. A quote exactly at the age limit is permitted. Neither connectivity nor successful contract execution is assumed measured. The reconstruction does not estimate lost money, approvals or production uptime. A 30-minute price expiry would withhold 31 of 41 gaps but also 373 in-band minutes. Testing faster price publication is more informative than simply reducing the count lifetime.

## Count-only stress replay, Sep 1–Dec 29

The [QQQ hourly series](https://query1.finance.yahoo.com/v8/finance/chart/QQQ?period1=1788220800&period2=1798588800&interval=1h&includePrePost=false&events=div%2Csplits) yielded 575 usable openings across 83 sessions from 577 raw rows. We require a positive opening print inside the interval, with minute-aligned time. Both valuations use the same opening print. Only the multiplier can differ. We use a separate 0.05% tolerance to detect smaller count errors.

[ERC-8056](https://eips.ethereum.org/EIPS/eip-8056) defines multiplier updates and cancellations. The [collector](../web/collect-qqq.mjs) checks both events for the [Robinhood Chain](https://docs.robinhood.com/chain/stock-token-apis/) QQQ contract on chain 4663 over blocks 50,000,000–150,004,199. Two changes and no cancellations were returned.

| Effective UTC | Block | Shares per token after | Notice |
|---|---:|---:|---:|
| 2026-09-22 00:10:34 | 69,210,998 | 1.000700791241405425 | 584 s |
| 2026-12-22 01:15:53 | 143,740,003 | 1.001904344008846442 | 594 s |

The replay schedules one confirmation per hour at minute 23, as observed in the later testnet series. During each simulated outage it skips the scheduled confirmations from announcement until 24 hours after effectiveness. It resumes at the next scheduled tick. There is no simulated advance knowledge of the new multiplier. A 6h policy would serve 561/575, block all 14 stale values and pause zero in-band observations. A 24h policy serves all 575, missing 14 gaps of up to 0.1201%. A 1h limit ties the 6h rule here. A 60s limit misses every opening observation because each sampled time is seven minutes after the scheduled tick. The time-of-hour effect is material. The results do not establish an optimal expiry or show an actual historical outage.

## Small blinded alert review

We chose two observations from each confusion-matrix cell of the 30-minute price-age rule, taking the first and third quartile positions within each group and requiring five contiguous earlier minutes. This selection purposely balances outcomes and uses known labels for sampling. It is exploratory, not an independent holdout. The two providers received only anonymous case IDs, input ages and the gap between the current candidate and a five-minute-old reference. The current market close and target label were withheld. Each provider reviewed the eight rows together in one API request. Neither model can change an oracle or submit a transaction.

| Rule or model | Correct / 8 | False alarms / 4 | Missed / 4 |
|---|---:|---:|---:|
| Price older than 30 min | 4 | 2 | 2 |
| Absolute gap to five-minute-old reference above 0.50% | 5 | 0 | 3 |
| Ollama gpt-oss:20b | 5 | 0 | 3 |
| TypeSafe jev-1.14.0 | 5 | 0 | 3 |

[Saved labels and decisions](../web/src/qqq-review.json) are scored in the offline tests. The models did not outperform the simple lagged-price comparator. A larger chronological holdout across assets and market regimes would be needed to estimate any benefit.

## Reproduce

Run from the web directory with Node 22.18 or later.

```sh
npm ci
npm test
npm run --silent history:qqq
npm run --silent collect:qqq -- qqq-comparison.json
npm run --silent history:qqq -- qqq-comparison.json
```

The first history command reads the frozen sample offline. The collector issues only read requests, creates a new file and refuses to overwrite it. The final command first checks equality with the archived inputs. Provider revisions, testnet resets and expiry of intraday history can prevent later re-fetches. Both extractions made on Dec 30 matched.

`npm run review:qqq` previews the eight feature vectors offline. Optional live review requires server-side `SPLITPROOF_OLLAMA_API_KEY` and `SPLITPROOF_TYPESAFE_API_KEY` in the process environment or in `web/.env.splitproof.local` (ignored by git). Keys from other projects are not used. `npm run review:qqq -- --live new-review.json` calls [Ollama](https://docs.ollama.com/api/chat) and [TypeSafe](https://github.com/typesafe-docs/typesafeai/blob/main/docs/02-quickstart.md) once each and may incur charges. Use a new output filename each time. Model outputs may change. Keep keys out of the frontend, repository and recordings.
