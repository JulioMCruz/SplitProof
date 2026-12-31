# Stellar listing review

[Liquidation simulator](https://splitproof.cc/liquidity.html) · [47-asset monitor](https://splitproof.cc/liquidity.html#coverage) · [Independent SPY check](https://splitproof.cc/liquidity.html#proof)

## Reproduce the screen

Use Node 24 in `web` after `npm ci`. No wallet is needed for these checks.

```sh
npm run scan
npm run verify:desk
npm run verify:consumer
```

The first command queries public networks. The second checks the saved trade sample and validates Ed25519 reports against the public key in [report-key.json](../web/src/report-key.json). To check a downloaded report run `npm run verify:desk -- file.json`. The third checks eight testnet transactions including the separate price post, the deployed contract hashes and the consumer’s pinned asset and oracle. RPC history is finite. A missing receipt fails verification.

- [Coverage](https://splitproof.cc/api/markets) checks mainnet pools CBAK…QWAO and CACS…MCY7. It reads their reserve lists and configured oracles, deduplicates identical oracles and calls SEP-40 lastprice for the reserves and every candidate by Stellar contract ID. #104 is a contract response. Unavailable transport is counted separately. A returned price alone does not establish freshness. The registry comparison uses **Stellar testnet** and Robinhood Chain. A late confirmation or scheduled change can require review.
- [SPY](https://splitproof.cc/api/markets?asset=SPY) and other catalog tickers receive four independent sale estimates. A read-only signed endpoint accepts just one ticker. The reference is Robinhood’s external USD token bid on chain 4663. We check currency, token address, halt flag, time and the relationship between the token bid and share bid × on-chain multiplier. A pending adjustment, 25 bp discrepancy exceeded, stale reference (300 seconds), or missing count withholds the illustration. The 25 bp tolerance is a display policy. Share counts, price and liquidity calls are not atomic.
- For each size the token amount is rounded down to seven decimals. [Horizon strict-send](https://developers.stellar.org/docs/data/apis/horizon/api-reference/list-strict-send-payment-paths) uses the pinned Stellar issuer and Circle USDC issuer. We display the highest matching destination amount and route identities. Quotes expire on the page after 60 seconds or when the reference expires. The displayed loan equals the selected dollar size × LTV. Uncovered principal is max(loan − quoted USDC, 0) at assumed USDC parity. Route changes, other venues, inventory, liquidation costs and execution can materially alter recovery. No path or transport error means recovery is unknown. The interactive simulator never sends a quote to Blend. A [separate testnet borrower](CREDIT.md) checks a signed, time-limited SPY observation before drawing.
- The [bundled observations](../web/public/desk-snapshot.json) are dated fallback data only. The interface labels them explicitly and disables signed downloads. The daily job at 16:12 UTC (retry at 16:42) records a private, write-once Blob per UTC date. It is a snapshot, not a full day of uptime. The public endpoint `/api/markets?day=YYYY-MM-DD` returns that signed document if available. A report can include missing readings. Verify individual fields before using it. SplitProof signs its reading, not a guarantee by Stellar or the issuer.

## Trade sample

At collection we enumerated native [SPY liquidity pools](https://horizon.stellar.org/liquidity_pools?reserves=SPY%3AGDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA). We requested Horizon trades filtered by both assets, issuers and liquidity-pool type, paging backwards in sets of 200 and checking pool identifiers. We retained only ID, UTC timestamp and SPY amount for 2026-12-01 inclusive to 2026-12-31 exclusive. [Five pools](../web/public/spy-trades.json) produced 573 unique legs on 29 days. The sum is 0.0250969 SPY, counting both directions. This excludes retired pools, other venues and order books. It does not measure borrowers. To recalculate these totals run `npm run verify:desk -- --offline`.

## Pinned oracle and consumer

[Oracle](https://stellar.expert/explorer/testnet/contract/CCN4ZQ23VABYHS23N37R4UQYUGV4YB72VU2PEN23KD7SNOHOQLSA7Y7K) · [Consumer](https://stellar.expert/explorer/testnet/contract/CCU6ETBLVFUHJFNDDIWGUV4WTMDDZDSRHDM2WQFRXHAGG4X7HC5QHRMH) · [Receipts](../web/public/consumer.json)

We deployed a new instance of SplitProof with the existing testnet price router, registry and hourly confirmation schedule. The read-only consumer binds to SPY and this oracle at creation. It rejects nonpositive prices, timestamps in the future, age ≥300 seconds and unexpected decimals. It cannot transfer assets. An RPC failure is not a valid observation. To rehearse on **testnet only**, build from the root with `stellar contract build --locked`, then run `node standalone.mjs` inside web. It creates an ephemeral faucet account and can refresh the shared testnet feed. It does not create a lending pool.

## Production gate

`npm run pilot:budget` after the build compares the five WASM digests with the tested artifacts and calls simulateTransaction on Stellar public RPC without signing or submitting. [Simulated upload costs](mainnet-budget.json) are only part of the proposed 50 USDC ceiling. The current payment offer supports testnet. The report deliberately stays unready pending a funded project identity, production price rights and publisher, deployment and storage costs, and a bounded 30-day publishing budget. No production oracle address is claimed. Keep the current public network reads separate from the testnet consumer. Do not use the demonstration backstop for real assets.
