# What can a Blend curator list at this size?

[Run the screen](https://splitproof.cc/sdk.html#depth) · [Signed observation](../web/public/depth.json) · [Policy](../sdk/src/depth.ts) · [Collectors](../web/src/depth-scan.ts)

A curator has a proposed $50 collateral lot. Before discussing incentives or deploying a pool, how much of the requested debt could a sale cover? The screen tests 47 **separate** listings. It does not assume the 47 assets can be sold simultaneously.

## A decision the curator can reproduce

On 31 Dec 2026 at 21:05:01 UTC, both providers answered for all 47 tokens. Each provider queried the same lot per symbol. The rows were collected over several ledgers. Only the two quotes for each individual asset are compared.

| Loan per $50 lot | Pass | Reject | Hold | Pass after removing best first market |
|---|---:|---:|---:|---:|
| $1.00 | 1 | 36 | 10 | 0 |
| $3.50 | 1 | 36 | 10 | 0 |
| $7.00 | 0 | 37 | 10 | 0 |
| $35.00 | 0 | 37 | 10 | 0 |

**Defer a $3.50 listing if backup depth is required.** Only SPY passed the baseline. QQQ was one of ten holds because its path lacked confirmation. A hold does not mean an asset has no bids. No reserve in the sample met both the base and stressed $3.50 thresholds. The two existing Blend pools previously checked had none of these 47 reserves. This is evidence for a pre-listing decision, not evidence of adoption.

SPY at ledger 66,291,912, selling 0.0688903 tokens for USDC

| Path | SDF | LOBSTR | Use |
|---|---:|---:|---|
| SPY → LIBRE → XLM → USDC | 4.6467962 | — | One provider only |
| SPY → LIBRE → USDC | 4.6030117 | 4.6030117 | Best confirmed |
| SPY → XLM → USDC | 0.4196788 | 0.4196788 | Remaining path |

The cap fell from **$3.9355749 to $0.3588253**. Removing just the top path would have left the same SPY → LIBRE market in the calculation. We excluded every path that starts with the best confirmed market on each provider. The remaining path can still share downstream markets with other paths. This is a simulated loss of one first market on a fixed observation. No order was cancelled and there was no fill.

## Rules and limits

1. Match the issuer-derived Stellar contract, Robinhood Chain multiplier and USD reference. Reject a stale or halted reference for use by marking it HOLD. Convert $50 to tokens and round down to seven places.
2. Ask [SDF and LOBSTR](https://developers.stellar.org/docs/data/apis/horizon/providers) for [strict-send paths](https://developers.stellar.org/docs/data/apis/horizon/api-reference/list-strict-send-payment-paths) to Circle USDC. These are two separately operated Horizon services observing **one** Stellar market, not separate sources of capital. Neither signs the data. SplitProof signs the timestamped observation. The two witnesses in the earlier Blend testnet demo still ran on one host.
3. Require provider replies within two ledgers and five seconds of each other. Compare complete ordered paths by asset and issuer. Use the lower output if they differ by at most 1% of the larger quote. Rank only those common paths. Never sum bids. If neither provider returns any route, REJECT for this size. Missing evidence or no sufficiently close path means HOLD.
4. Floor after a 5% execution haircut, floor again after retaining 90% and cap at 70% of $50. Assume no prior debt, no fees and USDC parity. PASS covers depth only. It does not check borrower eligibility, pool authorization, listing status, oracle support or enforceability. Check those independently. For shared debt use the [two-borrower test](JOINT.md).
5. Select **Remove best exit** to repeat the decision without that first market. A direct path uses USDC as its first destination. A different issuer with the same symbol is a different asset. Export the 47 rows and the signed JSON separately. Verify JSON before rebuilding decisions. The CSV is a convenience export.

## Reproduce

From the repository root with Node 24

```sh
cd web
npm ci
node --test src/depth.test.ts
node capture-depth.mjs
```

The test verifies the saved report offline. The collector runs a new unsigned read. To get a fresh signed report, run the [SDK example](../sdk/README.md#signed-depth-screen-for-47-stellar-assets) or use **Refresh 47 assets**. Reports may be served from the edge for 30 seconds and expire 60 seconds after collection begins. The fixed signed replay is always historical. Reference prices can become stale outside trading hours. No call requires a wallet or moves funds.
