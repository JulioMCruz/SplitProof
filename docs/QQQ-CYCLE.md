# Can a curator rely on a QQQ quote?

[Replay the decision](https://splitproof.cc/operators.html?pitch=4#qqq) · [Signed records](https://splitproof.cc/qqq-cycle.json) · [Current report](https://splitproof.cc/api/risk?asset=QQQ&case=morpho)

A curator evaluating a new Blend pool needs to know when to suspend a quote and when a borrower could request credit again. We tested the advisory pricing layer with fixed external balances, a 70% loan-to-value cap and USDG at par. The test did not originate a loan or change a Morpho position. A new Blend pool must select its oracle at creation.

## Three signed decisions

On Dec 30, 2026, after US trading hours, we read the public production endpoint around an hourly testnet update. We used the largest QQQ borrow position at Robinhood Chain block 150066672. The request, collateral terms and application to Blend are hypothetical. Prices are testnet feed posts. Their timestamps measure feed freshness, not exchange execution or open-market liquidity.

| Signed UTC | Price age | Capacity | Price receipt |
|---|---:|---:|---|
| 22:23:29 | 47s | $38,823.32 | [First post](https://stellar.expert/explorer/testnet/tx/d760312574b2384ee5e3dd50464efc18b30268e66c6375be5f7b31934e757416) |
| 22:27:43 | 301s | Withheld | [Same post](https://stellar.expert/explorer/testnet/tx/d760312574b2384ee5e3dd50464efc18b30268e66c6375be5f7b31934e757416) |
| 22:28:02 | 13s | $38,767.73 | [Recovery post](https://stellar.expert/explorer/testnet/tx/1762028131a537600d788afcbb583de610b64ded05191baa37aff8253a97cdc3) |

The price expired at 22:27:42 UTC. We deliberately triggered one price-only testnet update after observing the hold. The post landed 20 seconds after expiry. The next signed estimate arrived 19 seconds after the signed hold. The [registry confirmation](https://stellar.expert/explorer/testnet/tx/bf0190e180fb39ad2705c4ea105feb65da728872b0a9ff81d0d7f03231dca7e0) stayed unchanged. This is one controlled recovery, not a latency guarantee.

The 300-second ceiling applies to the price. The report itself can expire sooner, at most 60 seconds after observation. Each row is a separate reading. Neither the dashboard nor the verifier substitutes an archived estimate for a live quote. A hold has no capacity value, including when the user changes the request size.

The signed reports cover the $50,000 comparison. Switching to $35,000 recalculates the comparison in the browser from signed capacity. Reports came from SplitProof's own service. Ed25519 verification proves origin and integrity, not the quality of the input data. The source receipts are checked separately by the CLI. The test is independent of the five-session pilot.

## Verify from a checkout

From web after npm ci with Node 24, run the following commands.

```sh
npm run verify:cycle -- --offline
npm run verify:cycle
```

Both commands validate the pinned public key signature, inputs, source identities, timestamps, share count, valuation and both request sizes. The online command also reads the signed-feed events from Stellar testnet RPC and the registry transaction from Horizon while retained. The price-only update never calls the count reporter. The [testnet payment](https://stellar.expert/explorer/testnet/tx/059b4d74f430e38bfff960e9661957374ff71d2b3c2d943e6e29b3d6dabfcfc5) used disposable test funds. The batch returned 39 prices, including QQQ.

## Market decision

The desk uses three separate valuations. The original block's oracle gives $38,905.86 of modeled headroom. The signed sequence reuses those balances with Stellar testnet quotes. The market-wide analysis below is a separate snapshot.

[Anonymous market balances](../web/src/qqq-book.json) cover all ten open borrow positions in the [QQQ market](https://api.morpho.org/v0/blue/markets/4663:0x7508bd22c3b5623163666c34ef911c0bc36e36b4fce1a9093b7f22237e9016b0) at block 150087022. Total recorded debt was 252,456.933916 USDG. The collector checks matching state and positions blocks, pagination, aggregate borrow shares, token identities and decimals. No wallet addresses are saved. To take a later independent sample run `node capture-positions.mjs --qqq-book`. Expect the block and interest to change.

Each row tests an incremental request against each balance separately. We round debt up to cents and collateral down. The stress case multiplies collateral by eight while keeping price and debt fixed. It models a unit error. There is no claim QQQ actually split or that Morpho approved these requests.

| Increase | Fits at recorded valuation | Appears to fit after unit error | Decisions changed |
|---|---:|---:|---:|
| $35,000 | 1 of 10 | 5 of 10 | 4 |
| $50,000 | 0 of 10 | 5 of 10 | 5 |

A curator can use this to prioritize listings for review. The sample is evidence of external borrowing demand. It cannot establish adoption, real loan demand at these amounts or losses avoided.

## Availability budget

Previously a five-minute publication interval left no allowance for a feed age above zero. At a target interval of 180 seconds the system can absorb up to 120 seconds of price age and delivery delays before the next expiry. The weekday window is 13:00 through 20:59 UTC, including weekday holidays. Outside this window the hourly refresh remains, and estimates will often be unavailable.

As a sensitivity check, we held the publication interval constant and applied each of the 55 archived QQQ price ages (12–73 seconds) from [the historical sample](../web/src/qqq-history.json). The price gate alone would cover 14,199 of 16,500 seconds at five minutes and 9,900 of 9,900 seconds at three minutes. That model excludes missed posts, count delays, variable spacing and RPC failures. Observed availability is reported separately in the [signed pilot](https://splitproof.cc/operators.html#pilot-panel).
