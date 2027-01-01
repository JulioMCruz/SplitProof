# One buyer across two Blend loans

[Switch between the two funded bids](https://splitproof.cc/#funded) or download the [signed transactions and event preimages](../web/public/funded-depth.json). The desk needs to know how much a second loan can safely draw under a stated policy after the first loan has already committed part of a buyer's cash.

The [separate fixed-term experiment](WORKOUT.md) shows how C can pre-authorize custody so a keeper can close after maturity. Its terms cannot be applied retroactively to the voluntary sales here.

## Verify without a wallet

From a checkout with Node 24 or later, run `node verify.mjs --funded`. The command checks the two WASM hashes, deployment arguments, sources, signatures, quote inputs, token movements, reserves and final debt shares. It checks each transaction result hash against Horizon on Stellar testnet. Add `--offline` for the pinned recording only, with dependencies installed or cached. A network outage or reset may prevent historical confirmation. The [verifier](../web/src/funded-check.ts) independently computes both quotes with the SDK.

| Component | Testnet address |
|---|---|
| Funded desk | `CCIN7X53PABZP7IUEPNPMXHM77N5T6UIZ65LXI5ZOXVDJ3FYDRS5CE26` |
| Joint pricing | `CBI3CVQKJ52MFQPX2DASU7X27Q47NSTJQ2NHUOVWIBJNT5THMY5RARV7` |
| Dedicated Blend v2 pool | `CCXMIKIKQTNBMCC37A76WJVX6DHIHBXFXMJGSJKSSAYDK6DNYPOTOVNY` |

23 transactions, 115 seconds from upload to final release. Ledgers 6,550,267 through 6,550,290. The two offers run sequentially. The first deposit is returned before funding the second.

## What bound the loans?

The lender supplies 200 tUSD to a separate pool. The buyer posts cash in escrow. Counting the same asset as both funding sources would overstate available liquidity. The [contract](../contracts/funded-depth/src/lib.rs) checks the pricing program hash and calls it with the pinned three-position book from ledger 66,293,714. Joint sale proceeds fall 45% while prices stay fixed. **B is the second historical position, C the third.** They map to temporary test keys. No historical borrower signs here.

| Deposit | Risk room before draw | Available cash | Request | Actual payment |
|---|---:|---:|---:|---:|
| 70 · B | 53.4448539 | 70 | 53.444854 | 0 |
| 70 · B | 53.4448539 | 70 | 53.4448539 | 53.4448539 |
| 70 · C | 0 | 7.4913989 | 0.0000001 | 0 |
| 60 · B | 53.4448539 | 60 | 42.75 | 42.75 |
| 60 · C | 10.6948539 | 10 | 10 then 8.5500001 | 0 each |
| 60 · C | 10.6948539 | 10 | 8.55 | 8.55 |

All amounts use seven decimals. For each order, principal cannot exceed the minimum of the account quote, remaining group room and 85.5% of unallocated cash, rounded down. Each successful draw consumes principal and reserves gross cash rounded **up** using `ceil(principal × 1000 / 855)` in integer units. The 85.5% policy applies 95% then 90% coverage. The contract rechecks state during execution. A rejected draw returns a code and emits no token transfers. Transaction success alone does not mean credit was paid.

Each borrower can draw once per order. Repayment and sale leave cumulative allocations intact. No old round, duplicate draw, expired bid or early withdrawal can reopen capacity. New draws expire after 120 ledgers. Existing reservations survive expiry. The maker can recover unused cash only when both open slots and the pool's debt shares are zero.

## How the exit works

In round one B repays directly and the buyer gets 70 back. In round two the buyer prepays for synthetic collateral at 0.5 tUSD per tLOT. On borrower authorization the contract pays the reserved cash, repays Blend, withdraws collateral and delivers it to the buyer in one transaction per borrower. B delivers 100 tLOT and C delivers 20. The maker cannot withdraw between settlements. [Final release](https://stellar.expert/explorer/testnet/tx/48869f5a2cf64a5d8fcaf43a5478ac19bc7c4a00250d891c7173d08a9012ac6b) returns zero cash and zero outstanding debt shares.

This controlled test uses one operator with four temporary keys, a test oracle, synthetic collateral, 20 tUSD buffers per borrower and an unmodified Blend v2 binary in a desk-controlled pool. An uncooperative borrower can leave cash locked. A voluntary close does not prove default recovery. Interest, buyer pricing, incentives and recourse need separate validation. The order ledger covers this pool and bid only. Off-platform liquidity can still be promised elsewhere. [Auction tests](https://splitproof.cc/auctions.html#commitments) and [read-only mainnet checks](DIRECT.md) are separate experiments.

## Reproduce

Run `cargo test --locked -p funded-depth` and `cd web && npm test`. To create a separate testnet recording, build with `stellar contract build --locked --package funded-depth` and compare the binary against `web/public/wasm/SHA256SUMS`. From web, run `node funded-depth.mjs` with dependencies installed and the pinned pricing contract, backstop and dependency code still present on testnet. The runner uses Friendbot and writes to target. It never replaces the pinned receipts. A new run has different keys, ledgers and hashes.
