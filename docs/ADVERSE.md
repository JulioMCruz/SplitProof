# Liquidation stress on Stellar

[Try the four SDK presets](https://splitproof.cc/sdk.html#stress) · [Verify the Blend run](https://splitproof.cc/sdk.html#blend) · [Receipt bundle](../web/public/pool-adverse.json)

## A decision before listing

A Blend curator has to choose whether to enable a stock reserve, how much debt to allow across borrowers and when to stop new credit. We check the best observed Stellar path from a $50 slice of SPY to USDC. A single quote backs one shared debt budget. Selling the same slice twice is impossible. Losing the route entirely means HOLD. The read-only SDK also checks other sale sizes and assets.

| Signed SPY observation, Dec 31 UTC | Quoted USDC | Limit at 5% | Limit at 6% | $4 request at 6% |
|---|---:|---:|---:|---|
| [03:26:18](../sdk/examples/spy.json) | 4.8147232 | 4.1165883 | 4.0732558 | Pass |
| [15:10:45](../sdk/examples/spy-later.json) | 4.7163130 | 4.0324475 | 3.9900007 | Reject |
| [15:58:58](../web/public/pool-adverse.json) | 4.6644070 | 3.9880679 | 3.9460882 | Reject |

The first two quotes are fixed test vectors in both TypeScript and Rust. Only the third was used for this adverse pool. We deliberately selected a request between the two limits to demonstrate the boundary. This demonstrates enforcement, not how often a borrower would cross it.

## One wallet, one signed quote, two decisions

The [administrator](https://stellar.expert/explorer/testnet/contract/CAHUJI6EDEEZ6KTOQEG2DR47PY3WTLGDCODLQIJETL6TCXELXNENUBO5) controls a [dedicated Blend v2.1 pool](https://stellar.expert/explorer/testnet/contract/CDBVN46RUFJG5FRESDKSUCQFSD72HGGSAYUXDDCAUAVDM3ZC6XQRESXO). The adverse binary enforces a 500 bps minimum. A caller may request a stricter haircut. The signed mainnet observation is unchanged. Both contract and SDK round down to seven decimal places at each conversion, apply a 90% buffer factor to stressed proceeds, cap at 70% LTV and include existing debt.

- At +14s, the [6% scenario](https://stellar.expert/explorer/testnet/tx/a4b049b44e901324f84bad8dd350b699ba69652a53f06f1f09343321b50cc5ae) refused 3.9670780 tUSD. Debt stayed at zero.
- At +19s, the [5% scenario](https://stellar.expert/explorer/testnet/tx/4a7c8d11a1e63814efc38ee64c7843d53e8bcfa54a664c1c812715a036693e42) lent the same amount and locked the pool again in that transaction.
- At +29s, [another borrower](https://stellar.expert/explorer/testnet/tx/a26dc8c396d656c444f77d6d58a203b0c801a3976c7ebd5f87a240ed8ad3b822) could not draw another 1 tUSD. The verifier uses actual outstanding debt including rounding.

- [Expired at +69s](https://stellar.expert/explorer/testnet/tx/16b99e636e4526fb9562a7e737f2b85e54815f573c1452f319cad2122dae6b4f), the quote blocked credit. [Repayment at +74s](https://stellar.expert/explorer/testnet/tx/745c3b9bbb15c1c0813fb2942938e6e2c243cfdf8c9e2b1ba97c177e83b03b96) still worked.
- Two witness signatures [refreshed the quote](https://stellar.expert/explorer/testnet/tx/434666c5d027c48595fe3e0f16a164cec64ab674e64f5e53e10df23f6b5de00b). A [1 tUSD loan](https://stellar.expert/explorer/testnet/tx/fef0eefdfa35e2668f91346fea4022fe717d0016c34303bc4b7e300a17728af5) succeeded 25 seconds after expiration was enforced. Returning that principal left 0.0000003 tUSD of residual debt.

## Published contract

[Download the WASM](https://splitproof.cc/wasm/pool-policy-adverse.wasm) and compare its [SHA-256](https://splitproof.cc/wasm/SHA256SUMS) with the pinned deployment digest `efada24a592e72d7bc8bd44c28f604c9f141325dfd9aa7bb2ffa8d2bc9690659`. The offline verifier checks the bundled binary. The online verifier checks the deployed administrator as well.

## Reproduce

From `web` with Node 24, run the following commands.

```sh
npm ci
npm run verify:policy -- --adverse --offline
npm run verify:policy -- --adverse
```

The offline check replays signed input, vote identities, limits, elapsed times, return values and transfer events. It compares the SDK with all four decisions including expiration. The online check adds the deployed code, administrator, closed status, transaction envelopes and result hashes. The older [19 transactions](POOL-POLICY.md) have a separate WASM and pool.

To reproduce this exact adverse binary, use [the recorded source revision](https://github.com/JulioMCruz/SplitProof/tree/95b774fa84bb3f665e152a7f4e40540a8db336f2) before the joint policy was added. Run from that checkout with the pinned Rust toolchain and Stellar CLI.

```sh
stellar contract build --locked --package pool-policy --features adverse
mkdir -p target/adverse
cp target/wasm32v1-none/release/pool_policy.wasm target/adverse/
cd web
npm run verify:policy -- --adverse --wasm
```

For a new testnet run, use `node pool-test.mjs --adverse` from web after this build. It uses a new faucet account. A live SPY quote outside the demonstration range, missing quorum or a stale market aborts the demonstration. The script retries fresh observations without reusing votes. The first development run completed repayment but lacked a refresh signature. A second stopped before lending. We observed a two-second clock offset and now wait at most five seconds before re-reading the market. Future reports remain ineligible until their timestamp.

## Scope

This tests a credit decision against a hypothetical sale. No SPY was liquidated, no mainnet loan was issued and no realized recovery is implied. Execution price, market impact, gas and liquidation incentives can differ. The extra fee and USDC discount inputs are SDK scenarios only. Delay advances the freshness check. The contract uses ledger time. The test uses synthetic assets, a demo backstop, two local witnesses on one host and a publisher. The locked state also prevents normal deposits. This is an experiment for reserve listing decisions, with no evidence of production adoption.

## How often does a fresh quote change this decision?

[Interactive comparison](https://splitproof.cc/sdk.html#window) · [161 Horizon reads](../web/public/observations/spy.ndjson) · [Recompute offline](../web/src/exit-window.test.ts)

We fixed the adverse pool's lot at 0.0688503 SPY and its request at 3.9670780 USD. We asked Horizon for strict-send paths to Circle USDC every 15 seconds from 16:08:16 through 16:48:16 UTC on Dec 31. Of 161 reads, 161 returned a route, with 127 distinct best outputs ranging from 4.6258687 to 4.6722495 USDC. We held all other factors constant, including zero prior debt and the original collateral limit. At 5% slippage, 123 observations covered the request. At 6%, none did.

| Requote after | Starts | Pass to reject | Reject to pass | Largest observed decline |
|---|---:|---:|---:|---:|
| 15s | 40 | 1 | 2 | 17.03 bps |
| 30s | 40 | 2 | 3 | 27.64 bps |
| 60s | 40 | 3 | 3 | 25.74 bps |

Every fourth observation starts a minute. Compare it with the observations one, two and four samples later. The same starting observations are used across delays. At 60 seconds the first quote cannot authorize new credit. Each decision uses the newer quote at its own timestamp. The output is conditional on all other checks passing. The data do not establish actual slippage, fill probability or credit demand. The loan was selected near the threshold. No sampled price fell 5% in a comparison, and this short window cannot justify 5% as a safe margin.

These are unsigned observations collected by the developer. Each row records local timing, server date, route, output and response digest. The digest alone cannot authenticate historical Horizon responses. From web run `node --test src/exit-window.test.ts` to check the lot, sampling intervals, endpoint, arithmetic and decision counts. To collect a new 40-minute sample run `node observe-exit.mjs` from web.
