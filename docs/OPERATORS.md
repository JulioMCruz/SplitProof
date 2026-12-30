# Pool operator guide

[Trace the SanDisk split and recover an unchanged count](MAINNET-RECOVERY.md). The retry never overrides an announced change.

The first decision is whether to list an asset and how to check its share count before quoting a loan. Start with a watchlist, without a wallet or permission to change a pool. The monitor is a read-only observer. Only a pool configured with the SplitProof oracle uses its on-chain pause.

[Embed a QQQ estimate](POOL-WIDGET.md) or [check the missing-report and crash receipts](MISSING-REPORT.md).

## Alert history and recorded replay

Open `/operators.html#alert-log` to inspect changes from this browser tab. The monitor keeps the last 200 changes in session storage when available. It preserves open rows and keyboard focus across a refresh. A failed refresh marks prior data as last known and prevents exporting a fresh reading. Only a new verified match closes an alert. The log is a browser observation, separate from an on-chain oracle decision. No notifications are sent to third parties.

Open `/operators.html#alert-replay` for the independent [recorded trial](LATE-REPORT.md). Follow the observed mismatch, the report and the confirmed reopening. The trial leaves the live log untouched. The [widget](POOL-WIDGET.md) lets operators check the capacity of a selected market under a stricter age limit.

## Reproduce a check

From the repository root, use Node 22.18+ and run the following commands.

```sh
cd web
npm ci
npm run --silent alerts -- QQQ NVDA SPY
npm run --silent alerts -- --replay
npm run --silent market -- --json
npm run dev
```

Open `/operators.html`. The dashboard compares all 47 counts at startup. It waits 60 seconds between completed polls. The tab title and the live region change when a reading needs attention. Browser background throttling, a closed tab and slow providers affect detection time. For unattended use, run `npm run --silent alerts -- --watch QQQ NVDA SPY` and read one JSON object per poll. Stop with Ctrl+C. No credentials, outbound messages or hosted alert delivery are required.

| One-shot exit | Signal | Operator decision |
|---|---|---|
| 0 | Both counts agree, the scheduled report is current and no change is scheduled | Check price freshness, listing status and pool limits separately. A matching count alone cannot authorize a loan. |
| 1 | Sources disagree, a corporate action is pending or a scheduled report was missed | Inspect the effective time, pre-event value and reporter. Defer automated quotes until reviewed. |
| 2 | A provider failed, the batch was incomplete, an input was invalid or the registry is stale | Treat the result as unknown. Recheck providers and timestamps before resuming. |

The live monitor reads ERC-8056 multipliers through Robinhood Chain RPC and the testnet [share registry](../contracts/share-registry/src/lib.rs). It compares 18-decimal integers. A :23 UTC report is due by :28 each hour. A missing confirmation at :28 triggers review until the registry catches up, even if the two counts agree. See [the early refusal](EARLY.md). The stale threshold matches the six-hour count limit in [live.sh](../scripts/live.sh). The monitored changes are splits and dividends that change the share count. Cash dividends and an event unknown to both sources are outside this signal. Reads are sequential batches across two networks. A change during polling can produce a transient mismatch. Re-read before investigating.

## Verify a delayed report

[Open the timed testnet run and all 14 receipts](LATE-REPORT.md). From `web`, use `npm run verify:late` to replay the recorded answers against Stellar history. The first alert was advisory. A matching count after the report did not authorize new borrowing.

### Compare a missed report locally

Run this from the repository root.

```sh
cargo test --locked -p splitproof-oracle --test blend late_report_timeline -- --nocapture
```

The integration test loads [Blend's pool WASM](../vendor/blend_pool_v2.wasm) twice in a local Soroban environment. Both pools have ten tokens and $4,000 of debt. At the split the share price becomes $89.91, but each token should represent eight shares. At each offset the borrower asks each pool for another $100.

| Controlled time | Source / registry | Ordinary pool | SplitProof pool |
|---|---|---|---|
| +0 s | 8 / 1 | Refuses on $899.10 | Refuses on $899.10 |
| +120 s with report | 8 / 8 | Lends | Pauses without a price |
| +180 s after review | 8 / 8 | Lends | Lends |
| +120 and +180 s without report | 8 / 1 | Refuses | Refuses |

In the delayed run the inputs agree at +120 s even though the oracle is still paused. In the missing run a wrong value survives the whole observation period. These are simulated clock offsets. [Recovery transactions on testnet](SPLITS.md#L74) are separate evidence. The alert works only if the poll sees a discrepancy or a scheduled change.

## Check the market evidence

The [saved snapshot](../web/src/market-snapshot.json) includes timestamps, market IDs, borrowed USD, original token addresses, share multipliers, Stellar contract IDs, contract balances and testnet price availability. [The query](../web/src/market.ts) reads Morpho on chain 4663, excludes markets below $1 of debt, matches collateral to [the tracked assets](../web/src/stocks.json) by address and rejects duplicate market IDs. Morpho's GraphQL endpoint flagged its markets query for retirement. Recheck provider support if the command stops working.

On Dec 30, 2026, QQQ, NVDA and SPY accounted for about $618k of the matched debt. The sample includes small multiplier adjustments. A 0.2% difference in share count does not imply an 8-for-1 split or a credit loss. Stellar contract balances may include bridges. Asset overlap establishes a reason to evaluate the workflow. It does not establish adoption, willingness to pay or annual revenue.

An operator can evaluate the tool without deploying a contract. Choose a watchlist, save the JSON before a quote, compare it with the pool's existing controls and record whether the decision changes. For a new pool see [the integration guide](INTEGRATION.md). The issuer must still approve BENJI before a vault can hold the real asset.
