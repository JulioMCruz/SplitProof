# SPY exit and credit experiment

[Open the verified run](https://splitproof.cc/liquidity.html#credit) · [Signed inputs and XDR](../web/public/exit-loan.json) · [Soroban code](../contracts/exit-stage/src/lib.rs) · [Liquidity methods](EXIT-DEPTH.md)

## What happened on Dec 31, 2026

The SPY token bid from Robinhood at 02:58:28 UTC was about $733.61. We rounded $50 divided by that bid down to 0.0681559 SPY. A Stellar mainnet strict-send query for that exact amount returned 4.8118976 Circle USDC via LIBRE and XLM. We did not trade. The price, share count and path were read separately. Native paths exclude other venues and can disappear or be manipulated. Refresh all inputs before reviewing a listing.

The [reporter](../web/src/desk-api.ts) accepts a fixed [SPY query](https://splitproof.cc/api/markets?credit=SPY) and signs server-fetched data. It withholds the credit proof on a missing $50 route, halt, stale reference, pending count change or mismatch above 25 basis points. One Ed25519 key signs two domain-separated messages. This is one publisher, with no independent quorum. The [binary message](../web/src/credit-tick.ts) commits to all four routes via the signed JSON digest and includes the $50 inputs explicitly. The stage checks the testnet network ID, pinned key, amount, age and adjusted unit value. It initializes its test feed and registry from the signed observation. There is no refresh or production deployment path in this test fixture.

Two positions deposited identical test SPY in [one Blend pool](https://stellar.expert/explorer/testnet/contract/CB33JF5GP5HJNM3XQYPIHSLN6PIBJPFAWIU7YLYK4SQH4GZG353Z3LPK). SplitProof's SEP-40 oracle priced both. The pool's collateral factor was 80%. A separate contract controlled the second position and checked total debt before requesting credit. This example uses an illustrative haircut of 10%. Its limit was the smaller of $35 and 90% of the quoted USDC, or $4.3307078. A high exit quote cannot increase Blend's own borrowing limit. A direct borrower does not pass through this extra policy.

| Quote age | Action | Result |
|---:|---|---|
| 9 s | Open two positions | Equal collateral |
| 19 s | Direct $35 | Blend sent $35 |
| 24 s | Protected $35 | Held with zero debt |
| 29 s | Protected $4 | Blend sent $4 |
| 39 s | Add $1 | Held on cumulative debt |
| 64 s | Add $1 again | Expired takes precedence |
| 69 and 74 s | Return $4 and $35 | Both principal payments accepted |

The [blocked request](https://stellar.expert/explorer/testnet/tx/f612efcf6794db3dff93d7c5b3a652aad767ed0785eace6088101e7370668fcf) is a successful policy call without a transfer. The post-expiry $1 request also exceeded the limit. A unit test isolates the 60-second boundary. Remaining debt including rounding and interest was $0.0000003 and $0.0000013 in test dollars. No production asset moved.

### Reproduction

Use Node 24 in web after npm ci. Run `npm run verify:exit` to verify archived hashes against Horizon and deployed code via RPC. The oldest receipts may eventually age out. Offline mode verifies signatures and internal consistency only. From the repository root, build with `stellar contract build --locked` and run `cd web && npm run verify:exit -- --wasm` to compare the stage hash. To start a disposable testnet-only run, use `node exit-loan.mjs` after building. The script requires a current limit between $4 and $5 to repeat these exact requests. A different market or a slow ledger can prevent reproduction. It preserves the observed data and never substitutes a favorable quote.

## Mainnet cost review

[Simulation and fee samples](mainnet-budget.json) · [Budget script](../web/pilot-budget.mjs) · [Stellar resource fees](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering)

This estimate covers a separate five-contract oracle pilot. The testnet-only exit stage is excluded. For Dec 31 through Jan 29 inclusive, simulated code uploads totaled 89.8646973 XLM, about 9.96 USDC at observed ask depth. Three observed testnet price posts each cost 0.0104406 test XLM. We use the largest observed fee as a sensitivity assumption and 0.01 USDC per data batch from the testnet-only offer. Neither is a mainnet rate.

| Scenario | Batches | Data | Post proxy | Including uploads | Remaining from 50 USDC |
|---|---:|---:|---:|---:|---:|
| Current schedule | 4,064 | 40.64 | 4.70 | 55.31 | −5.31 |
| Three-minute window on weekdays only | 2,860 | 28.60 | 3.31 | 41.87 | 8.13 |

The current calendar includes 720 hourly ticks and 19 extra per hour during eight hours on each of 22 weekdays. The alternate scenario models 130 price batches per weekday over 6.5 hours. Holidays are included. It trades away off-hours coverage and was not activated. The hourly share-count reporter is separate. Totals use unrounded values.

The current schedule needs a data rate below 0.008695 USDC per batch even before setup, storage, renewals, count reports, retries, payment fees, hosting and licensing. Production data rights, publisher and actual inclusion fees remain open. The budget check intentionally withholds clearance. Recalculate with `npm run pilot:budget` after the WASM build. No mainnet transaction is signed or submitted.
