# When the buyer's bid expires

[Open the replay](https://splitproof.cc/auctions.html#renewal) · [All 16 receipts](../web/public/renewal.json) · [Program](../contracts/committed/src/lib.rs) · [Verification](../web/src/renewal-proof.ts)

A Blend curator has two different decisions. Should another account get credit? Can the original buyer withdraw the cash that backs existing debt? This version ends the right to take new credit at the deadline and keeps existing obligations funded. It runs on Stellar testnet only.

## One deposit through two approvals

The maker locked 4.8969057 tUSD. Two GitHub jobs signed the initial terms. A borrowed 2.0934270. The same maker extended the admission deadline from ledger 6,547,035 to 6,547,059 without moving money. A signed renewal clears approval immediately. A second signature round allowed B to borrow 2.0934270 after the contract accounted for A’s existing debt. Both certificates bind the exact expiry, parties, tokens, quantity, budget, pool and contract.

| Testnet receipt | Ledger | What to inspect |
|---|---:|---|
| [upload](https://stellar.expert/explorer/testnet/tx/74da2a66042b09e9b5d5225524412d26c03529326c83bce57291f1e1d65f6c7e) | 6546996 | Renewal program |
| [guarded-create](https://stellar.expert/explorer/testnet/tx/10cc9c19600797d49fb2b174142fab45bdab2c53329443b327040f9f6ef5d62c) | 6546997 | Dedicated test pool |
| [guarded-seed](https://stellar.expert/explorer/testnet/tx/859519bb8d101fae3d03651ad2a56e5b569ded3891d444080d5e8bce3d21cd67) | 6546998 | Test funds and reserves |
| [guarded-post](https://stellar.expert/explorer/testnet/tx/b8244c2bc7c8c6b1313ec13e111b474602c2a5bad4180f3bb4b25eaf31a3b903) | 6546999 | One transfer from the maker |
| [guarded-certify](https://stellar.expert/explorer/testnet/tx/37db2411111c6c95dc9c99c4b064872f5d968a43b96154f3316a76af690a26d7) | 6547006 | Original signatures |
| [guarded-draw-first](https://stellar.expert/explorer/testnet/tx/1289883a04691d1c1e2e91f93985a73f118bf5f8cb88b09fed1a01e7b9611da6) | 6547007 | Principal to A |
| [guarded-renew](https://stellar.expert/explorer/testnet/tx/9d3868a6cbe7cac3e231e861e661d226ba6c6af45baaa6097b89a58d9eb423cb) | 6547008 | New expiry on the same deposit |
| [paused](https://stellar.expert/explorer/testnet/tx/2594bb94b46055989d2a7e5b08a0521f911d5b69e5988864becd9e33cefa45cb) | 6547009 | One loan, approval cleared |
| [guarded-recertify](https://stellar.expert/explorer/testnet/tx/e8cf4729236c2d86c8a655519a04c292cd22fb3355d45d650730195df12f4f18) | 6547018 | Fresh signatures |
| [guarded-draw-second](https://stellar.expert/explorer/testnet/tx/76de3172d4db90038f0728daf390eff783d311cbcc05a721960a9afe680c97de) | 6547019 | Prior debt checked before B draws |
| [expired](https://stellar.expert/explorer/testnet/tx/e521edc343ca48e0648de543e66ad1f6fedbed412e62492d8a1a4a2037143aef) | 6547060 | Two loans, 4.8969057 still in escrow |
| [guarded-repay-first](https://stellar.expert/explorer/testnet/tx/299b08fb3f3c0864e304afbf13c243c6b9277b2d34564307debcd31e099e8801) | 6547061 | A repays 2.0934271 and recovers collateral |
| [partial](https://stellar.expert/explorer/testnet/tx/a1ad530552da036ce666f859047868fc675f4d874167352291c4f25cc6114354) | 6547062 | One loan, full escrow retained |
| [guarded-repay-second](https://stellar.expert/explorer/testnet/tx/1e31e77381dc91291f6cb0fdd82255b8334e60acefc622264c0cbe586381aa90) | 6547063 | B repays 2.0934271 and recovers collateral |
| [guarded-release](https://stellar.expert/explorer/testnet/tx/90230384111dd8f0a2af78a545030aaf2b5b9999f6f2cd4a192a6a18b81c1f54) | 6547064 | Buyer receives 4.8969057 |
| [closed](https://stellar.expert/explorer/testnet/tx/b4a279b22461d114c9e475d78a23a530e2b9340748ec4e98e3a13253e903ca11) | 6547065 | No open loans and zero cash in escrow |

The refund was confirmed 20 seconds after the expired-state observation. This is one measured interval, not a service guarantee. Each borrower received a separate test balance of 1 tUSD at setup to cover interest. Each authorized up to 2.20 tUSD for repayment. Blend returned the unused balance and the collateral in the same transaction.

[Initial jobs](https://github.com/JulioMCruz/SplitProof/actions/runs/53053507686) · [Renewal jobs](https://github.com/JulioMCruz/SplitProof/actions/runs/53053606776). Two hosts per round, four distinct keys. The lender enrolls the keys. One repository administrator and one upstream RPC remain shared dependencies. No third-party participation is claimed.

## Authorization and failure cases

The [scoped tests](../contracts/committed/tests/market.rs) use only the expected wallet, method, arguments, Blend submission and nested token transfer for each covered operation. They check a wrong signer, changed loan size, shortening the bid, signed terms from the prior expiry, missing recertification, early release, expiry with one open slot and settlement after expiry. Baseline arithmetic tests separately use blanket mocks. Only the successful trial calls above are public ledger receipts.

The trial uses 36 ledgers with a ten-ledger admission buffer, extended to 60 ledgers from the initial post. Standard terms use 600–1,200 ledgers and a 450-ledger buffer. The same buyer can extend before expiry while the original budget remains intact and before either auction starts. No extension moves the deadline backward. If there is no renewal, existing borrowers may close voluntarily before their auction. The lender can also start the controlled liquidation test for a single open position after admissions close. A fill during the Blend auction window can atomically deliver stock after bid expiry. Funds consumed in a fill reduce the remaining refund.

**Limits.** The [four auction receipts](COMMITMENTS.md) use an earlier program. This second trial proves repayment after expiry, not four new auction fills. The synthetic feed, voluntary users, test-only balances and limited two-slot pool keep this a benchmark. An unattended or unfillable auction can leave funds locked. A live deployment would need a recovery policy for a missed auction window, operational key governance and an economic agreement about the buyer's lock period.

## Cost of a tighter cap

The [worksheet](https://splitproof.cc/auctions.html#cost) uses the earlier auction receipts. Giving up 2.8131460 of principal at 10% APR for 30 days costs 0.0231217 of gross interest. Under an assumed 50% recovery, each occurrence of the measured shock would reduce unrecovered debt by 1.1025002 in the model. With zero additional costs, the first whole basis point at which this covers forgone interest is 2.10% probability over 30 days. At a 3% probability, the modeled difference is +0.0099532 tUSD. Add 0.01 tUSD of cost and it turns negative.

These are editable assumptions, not observed event rates or realized losses. The accounting combines lender revenue and backstop exposure. They can belong to different parties. For a counterexample, three real XLM positions at mainnet ledger 66,292,134 had a combined quote of 1,228.4256257 USDC against 525.6783084 USDC in debt. That observation gives no reason to cut outstanding credit based on joint depth alone.

## Reproduce

Use Node 24 from the repository root. The offline replay checks the bundled program hash, four signatures, term continuity, accounting, repayments and audit results. Online checks also match network results, callers, contract code and parameters. Stored data remains usable after a testnet reset. The optional job check needs an authenticated GitHub CLI and retained logs.

```sh
cd web
npm ci
npm run verify:renewal -- --offline
npm run verify:renewal
npm run verify:renewal -- --offline --jobs
npm run verify:bids
cd ..
make build
cargo test --locked -p committed
```

For a new trial use `npm run demo:renewal` in web with Stellar CLI 30.1.0, GitHub workflow dispatch rights and live testnet dependencies. Forks must point the runner and job verifier at their own repository. The runner creates disposable Friendbot accounts and waits for actual ledgers, about six minutes in this recording. It writes the original and compact receipts to target. Use `npm run verify:renewal -- ../target/bids-TIMESTAMP-receipts.json` before replacing the published sample.
