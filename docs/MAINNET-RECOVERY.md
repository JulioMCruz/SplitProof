# The SanDisk split and a missing share report

[Replay the case](../web/mainnet.html) after starting the web app. The event, loan comparison and registry exercise are separate experiments.

## Mainnet records

On 20 November 2026 the Robinhood Chain [pause](https://robinhoodchain.blockscout.com/tx/0xe9d3cc34db8675163ca980b9d54455fead391e6c51ccb6b05d827b12d0127528) at 02:45:15 UTC preceded the [issuer announcement](https://robinhoodchain.blockscout.com/tx/0x7c1b0cee7947ebd40e1f6d3d08b166c5420b022b0091dd34b4ca288c9d8d0f8f) at 02:45:43. One SNDK token went from one share to eight at 14:30. Updates [resumed](https://robinhoodchain.blockscout.com/tx/0x6133adb5ea1f0abfe6a55089e5d95fa353a0f2cf87a5db2d0cec05188c033d2e) at 15:03:50.

[The captured logs](../web/src/mainnet-case.json) cover blocks 119120050–119120630 of one SNDK/USDG pool on chain 4663. The [first observed post-split swap](https://robinhoodchain.blockscout.com/tx/0x14410916127bebbe19f4c674a7dcd0ee08f7c7c99f7e5a6d762892bf57aa1215) at +14 seconds exchanged 142.893294 USDG for 0.199805367125040175 SNDK. Truncating to six decimals gives 715.162440 USDG per token. The verifier checks the pool, token order, decimals, logs, block hashes and timestamps. First in this sample does not imply first on every venue. The bundle also records a separate QQQ multiplier change.

On Stellar, a [13 November SNDK/USDC trade](https://stellar.expert/explorer/public/tx/a35689083f08ac58d047a3d9d5b7b6258021e4b643953027cb779d26727c664a) involved 0.0000032 SNDK. It establishes a prior transfer, with no implications for depth or lending. The saved Stellar entries and deployed Blend code provide the environment for the local experiment. No mainnet transactions are needed.

## Local Blend comparison

The [Rust test](../contracts/oracle/tests/mainnet_stock.rs) starts each borrower with ten tokens and $4,000 debt. At the split the stale $755.16 per share times 80 implies $60,412.80. Only the control lends another $20,000. For the lab we assume USDG at par and inject the execution price divided by eight. At that price the collateral covers $7,151.62. The protected pool refuses $20,000 and allows $500. Including accrued interest the control ends $16,848.42 short and the protected pool ends $0 short. The opening-price example on the home page uses $89.91 per share and ends $16,807.24 short.

These are hypothetical positions. One trade cannot establish fair value or authorize reopening. Separately, a [public testnet exercise](LATE-REPORT.md) using a synthetic split shows a [loan refused at +130s](https://stellar.expert/explorer/testnet/tx/c822cfe2145fdf7e9284db2274ba81ac7584324fbcc0e805ea9ae239ba6a2f39) and [both pools lending at +195s](https://stellar.expert/explorer/testnet/tx/e55510168c32e014f57b1c1e41a9a7ae56996b67abfb83da618ebb6c4e6c3233).

## Stellar testnet recovery

[The run](../web/src/recovery-run.json) used an isolated registry, the existing registry WASM, a disposable reporter and an accelerated slot five seconds after the last initial report. The missing confirmation was deliberate. Each batch has 12 entries. Latency starts at the first local retry timestamp and ends at ledger close, with one-second resolution. It excludes setup and the time for the client to receive the last response.

| Recovered | Elapsed | Receipt |
|---|---:|---|
| 12 | 7 s | [Batch 1](https://stellar.expert/explorer/testnet/tx/b2d3e95d3c291b797ad6bd9b4cc105d3cbd77c0b4ec72afd5caad45a94f0d349) |
| 24 | 17 s | [Batch 2](https://stellar.expert/explorer/testnet/tx/8a0065e38b8bfd4d44339e24e352db12d184c9a6b76b4b1e8c04310cb5bc4a54) |
| 36 | 27 s | [Batch 3 including QQQ](https://stellar.expert/explorer/testnet/tx/9aa9d96b2a91244d674d02c652e86eb82e1d1630941f021abc467524fd0484cb) |
| 48 | 37 s | [Batch 4](https://stellar.expert/explorer/testnet/tx/ffa93410db1a7f79ce5048b9f86f334dc9055e111ec43e92902bb9eb1718fd75) |

The repeat found no entries due. Four recovery calls cost 0.0207328 test XLM. All 11 successful transactions including setup cost 11.1406878 test XLM. These are measured fees for this run only. Earlier development trials included a failed single-batch initialization and a preflight with the source ahead of Stellar time. The harness now initializes in groups of twelve and waits for an actual ledger close before submitting.

The verifier reads the eleven Horizon envelopes and checks transaction hashes, calls, fees, ledger times, code hashes, original records, retry arguments and eight public source block headers. A later testnet reset or a pruned endpoint may prevent rechecking. The absence of a write on repeat is a local observation. Source block headers do not prove historical contract state.

## Operating the retry

The primary job runs at :23 UTC. A missed slot triggers an early hold at :28 under the widget policy. The existing deployed QQQ oracle retains its six-hour expiry. After deployment the authenticated GET route `/api/recovery` runs at :26 and :31. It requires the existing server-side `CRON_SECRET` and testnet `REPORTER_SECRET`. Check contract lifetime and the guard address before enabling. The guard is stateless. The cron targets the configured testnet registry, separate from the disposable one.

Only overdue entries are considered. Two fresh advancing blocks must agree with the prior count and effective time. Both reads share one RPC and one trusted signer. Pending, changed, missing, inconsistent or stale data cannot trigger a retry. The [guard](../contracts/report-guard/src/lib.rs) checks authorization, threshold one, original timestamp, origin, multiplier, effective time and pending action again inside the transaction. It allows an attested observation no older than 60 seconds, within 900 seconds of the slot. It does not independently validate the source. If a batch fails, keep the hold and inspect the next attempt. Confirmed batches are skipped. A lasting outage needs operator attention. No price is refreshed by this route.

## QQQ counterfactual

The [replay](../web/src/recovery-impact.ts) uses the same 780 minute closes and signed prices in both arms. It assumes the unchanged counts could be confirmed, with a fixed 37-second delay even for QQQ. It only inserts confirmations from attempts inside the window, available after the simulated completion. The observed closes serve only to grade the decisions.

At an absolute error threshold of 0.50%, 739 minutes were in band. With the early deadline, 90 of those minutes would pause. With successful retries one would pause. Availability moves from 690/780 (88.46%) to 779/780 (99.87%). With the source unavailable it stays at 690/780. These are minutes, not distinct incidents. The same 41 out-of-band minutes pass in both arms. A correct count cannot repair an old price.

The [separate rolling audit](../web/src/session-audit.json) covers Dec 28–30 through 20:20 UTC, including one partial session. Of 1,130 minutes, 1,015 had a price no older than 24 hours and just 95 had one no older than five minutes. A configured five-minute schedule alone cannot establish delivery.

## Reproduction

From the repository root, with the Stellar CLI, Rust and Node 22.18 or newer installed, run

```sh
stellar contract build --locked
cargo test --locked -p splitproof-oracle --test mainnet_stock -- --nocapture
cargo test --locked -p report-guard
cd web
npm ci
npm test
npm run replay:mainnet
npm run verify:mainnet
npm run audit:sessions
npm run dev
```

Open `/mainnet.html`. Replay works offline after installation. Verification and the rolling audit make public reads. Running `npm run demo:recovery` separately creates a fresh testnet account and writes testnet transactions. Its trace goes to `target/recovery-<public-key>.json`. No production credentials are needed.
