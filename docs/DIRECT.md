# Check the pool before signing

A desk can check Blend Fixed v2.1 without becoming the pool administrator. The [browser](https://splitproof.cc/#handoff) and the [standalone inbox](../integrations/credit-desk/accept.mjs) both perform read-only Stellar RPC calls for live orders. The desk uses a separate decoder from the proposal API. The browser and the desk share this decoder.

## One minute from a checkout

Run `node verify.mjs --joint-depth` with Node 24. It replays the [signed proposal and second observation](../web/public/direct-source.json), compares all saved WASM outputs for B and confirms eight transactions with Horizon. Add `--offline` to skip network inclusion checks. The historical proposal has expired. No replays grant credit.

For a new read, first install the consumer from the repository root.

```sh
cd integrations/credit-desk
npm install --ignore-scripts --no-save --package-lock=false
node read-live.mjs
```

This asks for B's 100 USDC base proposal with a random order reference. It verifies the issuer and order, reads the pool and oracle directly and prints a hypothetical 45% reduction in joint sale proceeds. To check both signatures, use the [handoff instructions](ADVISORY.md) and pass `live` to the consumer before expiry. Both paths fail closed when data cannot be verified.

## What a second read establishes

At ledger **66,296,302**, the issuer read mainnet.sorobanrpc.com and the consumer independently read soroban-rpc.mainnet.stellar.gateway.fm. Both reported the same ten storage entries and the same XLM and USDC oracle values. The XLM/USDC ratio was 0.1065591. The simulated 45% cut gave 55.0542117 USDC at that observation. This differs from the historical 53.4448539 in the testnet exercise below.

- The consumer constructs its own keys for the expected cohort and pins the pool, WASM, factory, backstop, configured oracle and two assets. It reads the contract instance, reserve list, factory registration, four reserve records and three positions. It compares the raw XDR and modification ledgers, verifies enabled reserves, status and risk factors, then recalculates collateral and debt with integer rounding.
- It simulates two read-only lastprice calls on the pinned oracle and compares price, timestamp, feed identity, price ratio and freshness. An oracle read must be within three ledgers of its pool observation. The order expires in at most 60 seconds. The signed price cannot be 15 minutes old.
- SAME_LEDGER requires the pool and all four price reads at one ledger. UNCHANGED_REREAD means the bytes and modification ledgers agree across separate observations. It does not imply historical state retrieval. A later change is inconclusive. Before signing, the page may request up to two fresh orders. The inbox never substitutes a different order. A disagreement at the same ledger blocks the decision.
- The independent client prefers a different provider from its own allowlist. It can fall back to the issuer's endpoint if transport fails, and reports both endpoints. No receipt can supply a custom URL. A saved response is reproducible evidence, not a consensus proof. Simulated market cuts and indicative Horizon exit quotes remain separate from pool and price verification. There is no binding bid or payment here.

## B at a fixed price

[See the six results](https://splitproof.cc/#joint-depth) · [Contract](../contracts/joint-depth/src/lib.rs) · [Receipts](../web/public/joint-depth.json) · [Local WASM grid](../web/public/joint-grid.csv)

The stateless [Soroban testnet program](https://stellar.expert/explorer/testnet/contract/CBI3CVQKJ52MFQPX2DASU7X27Q47NSTJQ2NHUOVWIBJNT5THMY5RARV7) pins the same three-position XDR book at mainnet ledger 66,293,714. It holds individual quotes, prices, debt and balances fixed. Only the combined sale proceeds change. Its single method quotes up to 100 USDC for the second position. No loan, collateral movement or pool permission is involved.

| Cut | B's proposed USDC | Testnet ledger |
| ---: | ---: | ---: |
| 0% | 100.0000000 | 6,549,832 |
| 40.54% | 100.0000000 | [6,549,833](https://stellar.expert/explorer/testnet/tx/00eb5b4e45abaf25552f62bcda3b9dcb717046c15c9707a002e7417047f620d4) |
| 40.55% | 99.9680473 | [6,549,834](https://stellar.expert/explorer/testnet/tx/7f9504be6279eda4466e2401c4aee1ace7bad66e832992527b0b780a38fba87a) |
| 45% | 53.4448539 | 6,549,835 |
| 55% | 0.0000000 | 6,549,836 |
| Reset to 0% | 100.0000000 | 6,549,837 |

Deployment and the six calls span 35 seconds of ledger time. At 55% the group is short 51.1016481 USDC. Resetting the assumption restores the simulated limit. The [testnet runner](../web/joint-depth.mjs) creates new transactions and is unnecessary for verification.

The Rust host test executes the shipped binary locally at every integer cut from 0 through 9,900 basis points. The SDK separately checks combined proceeds, individual room, group room, deficit, offer and valuation, all in 10⁻⁷ units. The resulting 59,406 comparisons cover B on this fixed book only. Run `cargo test --locked -p joint-depth` to reproduce the WASM grid. The earlier [A comparison](ADVISORY.md) changes price and liquidity together and uses a funded bid.
