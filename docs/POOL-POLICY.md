# One exit budget across two borrowers

[Open the verification page](https://splitproof.cc/liquidity.html#policy) · [Inspect the 19 receipts](../web/public/pool-policy.json) · [Read the contract](../contracts/pool-policy/src/lib.rs) · [Compare the earlier bypass](CREDIT.md)

## A listing decision

A curator considering a new SPY reserve needs to decide how much can be lent against a shallow route. Giving each account the best $50 exit quote spends the same liquidity twice. On Dec 31, 2026 the second signed observation valued 0.0682540 SPY at about $50 and returned 4.8147232 USDC on a native Stellar mainnet strict-send query. We used one 4.3332508 tUSD ceiling across two test borrowers. A quote is indicative. Other venues, price impact at execution, fees, path manipulation and liquidation delays can change recovery. No sale took place.

Both positions posted 0.08 test SPY each. Only a $50 slice counts for the entire pool. This is an illustrative fixed tranche and haircut. A production curator would need executable depth across sizes and a liquidation study. The wallet borrowed 4, leaving too little for a separate treasury to borrow 1. At 69 seconds credit expired. The wallet returned 4 while frozen. A fresh quorum authorized 1 for the treasury, which returned 1. Accrued interest and rounding left 0.0000003 tUSD of aggregate debt.

## How Blend enforces the decision

The [pool](https://stellar.expert/explorer/testnet/contract/CBRYLDTZWDGAAJAPNSMVWIVHI64R3CV4BEWV76HHGN44X6RNDDF4COZX) uses unmodified Blend v2.1 code with synthetic test assets, a demonstration backstop and a dedicated [administrator](https://stellar.expert/explorer/testnet/contract/CBLJZULE6ANJUPYQVA7W34KIOCU34JG4X4T6HE72ZGXWC4EAOVI5KCIO). The constructor requires the Stellar testnet network ID. The administrator keeps [status 4](https://github.com/blend-capital/blend-contracts-v2/blob/c19abee5b9be4f49e0cda9057e87d343e5dcc095/pool/src/pool/status.rs). This blocks new deposits as well as borrowing between draws. Repayments remain possible. This setup cannot be imposed on an existing independent pool.

- The policy checks total tUSD debt using the reserve's debt supply and rate, rounded up. The ceiling is the smaller of 35 tUSD and 90% of the signed exit. Blend also checks borrower health.
- An authorized draw opens the pool, submits one fixed borrow to the authenticated account, closes the pool and rechecks debt within one atomic invocation. A failing assertion rolls back the whole call. No arbitrary batch or callback is accepted.
- [Before lending](https://stellar.expert/explorer/testnet/tx/1f73b53f628e51dc55c6bfbbc37eb4a46a0e93bcef1bf759fed0fe0262158782), [after the first loan](https://stellar.expert/explorer/testnet/tx/3f05afeeaa97a277af0949ca6017d92c36f29cacab2039d574edc4384c581fb9) and [at the end](https://stellar.expert/explorer/testnet/tx/e315f3040557854fd2bd0c698cdacee91eea47df9f3284335aea6edfb29e2ec5), the treasury tried submit, submit_with_allowance and flash_loan. Blend returned error 1206 three times and 1204 for update_status. The outer probe succeeded by recording these failures. This is route coverage for this fixture, not a security audit.

## What the signatures establish

The [publisher](../web/src/desk-api.ts) signs the report and a typed [binary observation](../web/src/credit-tick.ts). These count as one vote. Each [witness](../web/policy-witness.mjs) verifies the report and rechecks Horizon, the share count and prices. Its signature also binds the contract address. A bit mask counts two distinct keys out of three. Signing twice has no effect. The second round used publisher plus witness A. The third used witnesses A and B. Both still required the publisher's JSON. The processes had separate ephemeral keys on one host. Publisher availability, common data sources and operator control remain correlated.

Quotes expire after 60 seconds. The reference must be under 300 seconds old. The adjusted share price must agree within 25 basis points. Accepted times advance strictly. A changed share count requires a fresh fixture. No key rotation or production governance is implemented. For a separately operated trial, an operator can run `node policy-witness.mjs /secure/ed25519.pem C...` with a pinned stage address, reading one JSON object containing stage and report per line. Register public keys at construction. The automated demonstration creates its own keys.

## Reproduce

From web with Node 24, run `npm ci` then `npm run verify:policy`. The [verifier](../web/src/policy-receipts.ts) checks signatures, exact on-chain votes and arguments, result preimages, transfers, code hashes, current administrator and frozen state. The offline option checks the signed archive and decoded outcomes without proving ledger inclusion or current state. Testnet history can expire.

To reproduce this original binary use commit [824fba3](https://github.com/JulioMCruz/SplitProof/tree/824fba3c9300bdcd480bf849cd4e7c26950b5149). Build with `make build` there and run `npm run verify:policy -- --wasm` from web. The [adverse pool](ADVERSE.md) has a separate WASM and recording. Both recordings can be verified against the ledger from current main. For a new testnet-only pool run `node pool-test.mjs`. This creates test accounts and writes a fresh recording under target. It stops if market conditions do not support the specific $4 to $5 demonstration range. A different deployment needs its own recorded identifiers.

## Pilot economics

[Calculation](single-budget.json) · [Payment and publication](../web/public/spy-payment.json) · [Stellar fee model](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering)

For Dec 31 through Jan 29 inclusive we modeled 4,064 updates at the current schedule or 2,860 at 130 per weekday. These are schedules, including holidays. The PerkOS endpoint offered only testnet settlement. SPY and QQQ each advertised 0.001 test USDC, versus 0.01 for the batch. We bought SPY once and verified the payment and signed feed post on testnet. Fees were 11,721 and 4,332 stroops. No mainnet payment was made.

| First 30 days, USDC equivalent | Current | Weekday window |
|---|---:|---:|
| SPY data at test terms | 4.064 | 2.860 |
| Payment and publication proxy | 0.725 | 0.510 |
| Five simulated code uploads | 9.982 | 9.982 |
| SPY subtotal | 14.77 | 13.35 |
| Earlier batch model with historical post proxy | 55.34 | 41.90 |

The batch model uses different post samples and excludes payment fees. Only the data component isolates the effect of switching to SPY. The current cadence would save 36.576 USDC in assumed data charges alone. Mainnet p95 inclusion was 200 stroops at ledger 66279218. We keep that sensitivity separate because full testnet fees already include inclusion. A price refresh does not keep 60-second credit continuously open. The pilot needs on-demand quotes at draw time.

The five uploads cover the base feed and consumer stack. They exclude new pool infrastructure and the testnet-only administrator. Also unpriced are creation, initial storage, renewals, witness operation, hosting, data rights and any production premium. The remaining 35.23 USDC is a ceiling for omissions under a $50 budget. **Mainnet remains on hold.** Obtain written redistribution terms, measure a production-compatible pool setup and get separate operators before funding a pilot. [Commercial market data plans](https://twelvedata.com/pricing-business) illustrate a separate licensing question and do not establish pricing for this token.

After building, run `node pilot-budget.mjs --single` from web for read-only simulation and receipt checks. The sample depends on RPC history. `node price-sample.mjs` makes a fresh testnet-only purchase and writes target/spy-payment.json. Review and replace the archived sample explicitly before using a different observation.
