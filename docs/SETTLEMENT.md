# Two settled auctions on Stellar testnet

[Replay both pools](https://splitproof.cc/auctions.html) · [Nine receipts](../web/public/settlement.json) · [Soroban fixture](../contracts/settlement/src/lib.rs) · [Independent replay](../web/src/settlement.ts)

A Blend curator considering a stock reserve has two different numbers. A reference price values the collateral at about 100 tUSD. A buyer for that exact quantity offers only 4.8969057 tUSD. How much debt should the pool issue against it?

## Recorded outcomes

All cash amounts are in test dollars. The collateral column is in test SPY. Click the principal and ledger numbers to open the respective receipts. The auction begins one ledger after the opening transaction. Times run from the opening transaction to the fill.

| Blend v2.1 pool | Lent | Start ledger | Fill ledger | Elapsed | Sold | Buyer paid | Repaid to pool | Backstop debt |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| [Standard credit](https://stellar.expert/explorer/testnet/contract/CCHQVHB3RHU25KC7MUDDMHEUIFULNM3OZ4RS253J5UOJH5PZFIX3TP6B) | [7.0000000](https://stellar.expert/explorer/testnet/tx/82a75740d702c08f3579fb300c6ce7a70a01a3dc6e1d804fda533ddd14bfec10) | [6545693](https://stellar.expert/explorer/testnet/tx/3bfd6fdbe33b0eebfa00b9b8ce46a6c2d655ff482d099c0b4caec5b3554a820a) | [6545956](https://stellar.expert/explorer/testnet/tx/2ed4db74c68ccec92723050142a11f73f9ac7e129d307d7128be6c261eb1fbab) | 22m 0s | 0.1376988 | 4.8969057 | 4.7950008 | **2.2050004** |
| [SplitProof](https://stellar.expert/explorer/testnet/contract/CCGAH6QAQRL4FUPQNZIKGEGJG67XCHEOCPICB6K5OPZI3PXIOONIBBPW) | [4.1868543](https://stellar.expert/explorer/testnet/tx/dad5a2febdffb58f24d6222e84791e7c0c9cdcd886b4c00185ce92bf273b70e5) | [6545694](https://stellar.expert/explorer/testnet/tx/8cead376b9d79c807f0d74e113a056d531dee023d2d962fb1f660ada0bad7567) | [6545868](https://stellar.expert/explorer/testnet/tx/e9d23208a5253f47c691d4dad58aeb18c017b2564eede8a0dcf9844d20035111) | 14m 35s | 0.1197979 | 4.2603059 | 4.1868546 | **0.0000000** |

The control issued 2.8131457 more tUSD. The protected pool forwent that credit and transferred 2.2050004 less tUSD of debt to the test backstop. That is a liability measured at settlement. It does not establish a final depositor loss, a dollar saving in production, or a default probability.

## What changes and what stays fixed

1. The [two-wallet proof](JOINT.md) uses a publisher and two local witnesses to authorize loans. It demonstrates an atomic policy with actual debt shares. For this separate experiment we freeze its historical mainnet quote and consolidate the two lots into one position per pool so a single auction can test the full exit. The fixture enforces the replay limit directly. It does not request fresh signatures.
2. The same test account supplies 200 test dollars and deposits 0.1376988 tSPY in each separate pool. The [Blend pool WASM](../vendor/README.md), synthetic feed, reserve settings, 80% collateral factor and mock backstop are the same. Underlying tokens, oracle contracts and pools have separate addresses. The test harness restricts the pools between calls. At origination the only difference is the amount lent. Standard credit issues the requested 7. SplitProof first floors 95% of 4.8969057 and then floors 90% of that result at seven decimals.
3. Each stage holds 4.8969057 test dollars before the loan as an escrowed test bid. Both feeds then mark the combined lot at approximately 3.80. That artificial shock forces both auctions. It is separate from the fixed test buyer price. No stock was purchased or sold on mainnet.
4. The runner uses the same rule for both pools. It looks for a bid covering 101% of the principal portion payable under the [Blend auction curve](https://github.com/blend-capital/blend-contracts-v2/blob/v2.0.0/pool/src/auctions/auction.rs). Up to tick 200 the fraction of the lot grows by 0.5 percentage points per ledger. After tick 200 the fraction of debt the liquidator must assume falls by 0.5 points per ledger. The [interactive timing simulation](https://splitproof.cc/auctions.html#timing) holds interest flat, excludes fees, and rounds lot and debt shares in opposite directions. The first targeted ticks are 173 for the protected loan and 262 for the control. Inclusion can be later. Observed ticks were 174 and 263, respectively. The transaction also checks that actual proceeds cover actual repayment.
5. A distinct test liquidator has 10 tUSD of temporary working capital in each arm. Blend fills 100% of the auction, repays the assumed debt and sends the seized collateral and excess repayment to the stage. The stage pays the filler the proportional bid plus the refund. The transaction checks the pool's balance delta, the buyer's remaining cash and collateral, and the liquidator's proceeds. Unseized collateral stays with the borrower. Interest and rounding explain why pool cash and original principal can differ. The remaining debt shares are measured on the backstop and converted using the reserve rate, rounding up.

The reaction time matters. The integration test deliberately waits to tick 205 for the protected pool and finds residual debt too. The fixed buyer is part of the experiment. A historical Horizon quote cannot guarantee that a future buyer will exist.

## Mainnet control

[Read the positions](https://splitproof.cc/auctions.html#book) · [Raw snapshot](../web/public/blend-book.json) · [Capture](../web/capture-blend.mjs) · [Calculation](../web/blend-book.mjs)

On December 31, 2026, we scanned eleven consecutive 9,000-ledger windows for borrow events in [Fixed v2.1](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO). The RPC returned 101 events from seven distinct accounts. This is an activity sample, not a census. We selected every observed position with only XLM collateral and only USDC debt. Three matched. Balances use stored reserve exchange rates at ledger 66,292,134, with collateral rounded down and debt rounded up. At the same ledger Horizon returned direct XLM to USDC quotes for the three full quantities separately and together.

| XLM | USDC owed | Separate quotes | Joint quote | Difference |
|---:|---:|---:|---:|---:|
| 11,532.2801765 | 525.6783084 | 1,228.4283940 | 1,228.4256257 | 0.0027683 |

The joint sale would still cover the debt. This example helps distinguish a deep market from the thin SPY quote. It does not imply these accounts needed liquidation, that Blend already accepts SPY, or that a curator adopted SplitProof. The raw ledger entries and Horizon paths are saved observations, without a consensus proof of historical responses.

## Run it

From the repository root with Node 24, Rust and Stellar CLI as in the repository toolchain.

```sh
cd web
npm ci
npm run verify:settlement -- --offline
npm run verify:settlement
# While the mainnet RPC retains these three transactions
npm run verify:settlement -- --events
```

The offline check replays the signed source quote, the fixture code hash, the decoded auction events, token transfers, share math and captured mainnet quotes. The network check also matches all nine envelope hashes, successful result digests, invocations and deployed code hashes against Stellar testnet. No wallet is required. Testnet history and contract entries can expire.

To run a new test, use `make build && cargo test --locked -p settlement` from the repository root and `npm run demo:settlement` from web. The latter writes only to Stellar testnet, uses two throwaway faucet accounts, takes about 22 minutes at five seconds per ledger and writes its recording to target. It requires the listed fixture WASMs and backstop to remain available on testnet. The command prints the recording path. After both auction starts are recorded, an interrupted wait can resume with `node settle.mjs <path>` from web before either auction expires. A fresh fill account is used on restart. To collect a new public sample separately, use `node capture-blend.mjs ../target/sample.json` from web. The capture requires at least two qualifying positions and matches quotes to a single ledger.
