# A QQQ loan in Blend on Stellar testnet

[Open the borrower ledger](https://splitproof.cc/operators.html?pitch=4#qqq) · [Download the recording](https://splitproof.cc/qqq-pool.json) · [Contract](../contracts/qqq-stage/src/lib.rs) · [Verifier](../web/src/qqq-receipts.ts)

## What a curator can check

One Blend v2.1 pool lends test dollars against a test token with the code QQQ. The stage contract owns the position and calls Blend with its own authorization. The starting balance is 361.1451056 QQQ and 130,924.18 tUSD of debt, using the amounts from a [real external position](PILOT.md). The token is a disposable Stellar asset. No Robinhood Chain assets, wallet balances or customer funds move.

The stock reserve has a 70% collateral factor. The test-dollar liability factor is 100%. The stage deposits 400,000 tUSD of liquidity on behalf of a test visitor. It uses the registry's confirmed QQQ multiplier at setup, rejecting missing or old counts and pending changes. The isolated registry copies that count once, so price expiry can be studied independently of count availability. The feed router forwards QQQ to the shared signed testnet feed. Only the test dollar uses a fixed USD quote. The same price rule as the desk is applied by setting the oracle's inclusive age cap to 299 seconds.

## Recorded on 31 December 2026 UTC

[Pool](https://stellar.expert/explorer/testnet/contract/CAGMFGYO342IKZKBE7ZWSIRU2BSSIDINXYY3EBUZFHTWC4K4X7QG33OC) · [Oracle](https://stellar.expert/explorer/testnet/contract/CDHZHHSDYJCWIUU3JWGFW7DSJ5UEDJNQ4L4WGH4AFQOFZX24NR533IZM) · [Borrower](https://stellar.expert/explorer/testnet/contract/CBCJYH26GCSYXPPQHGLRMGGPSUX5TI4ZAD6SU2G72DJCORTFXMUP7W7D) · [First feed post](https://stellar.expert/explorer/testnet/tx/542c5de6d730d1e8d3303ae0d06c974cf365b0c1f089e02614852a4d28658ea7) · [New feed post](https://stellar.expert/explorer/testnet/tx/4efca3f054dc4a4dbd5fdde40ec2dc9cc191da9e3260dea9b6e936be2aa1ba8f)

| UTC | Request | Price age | Result | Borrower balance | Debt shares in base units |
|---|---|---:|---|---:|---:|
| [00:53:27](https://stellar.expert/explorer/testnet/tx/2ec421cc8589f9b7fae13dfc56eb66c9fc34519301c85e8f9a29f95b4f54cd22) | Starting debt | 58s | Open | 130924.18 | 1309241800000 |
| [00:53:32](https://stellar.expert/explorer/testnet/tx/4c9b91decab76163b50c7277fe4805d9472439349c8838037b09aef150e88ec0) | Draw 50000 | 63s | Refused | 130924.18 | 1309241800000 |
| [00:53:37](https://stellar.expert/explorer/testnet/tx/2152ff816fd02bb62d6b0469ffcde459b49a43b7f4ffb6c3e19fe0832842ad4e) | Draw 35000 | 68s | Accepted | 165924.18 | 1659241794535 |
| [00:53:42](https://stellar.expert/explorer/testnet/tx/9099d9604586e971e21897c5e6cbce3127548d794ef441cd264655ec79c37655) | Repay 35000 | 73s | Accepted | 130924.18 | 1309241802309 |
| [00:57:42](https://stellar.expert/explorer/testnet/tx/06a92c4b4b0d3bf6bb0386ecf6867a4e8d2c8b97867cd31eaca698206bef529a) | Draw 35000 | 313s | Refused | 130924.18 | 1309241802309 |
| [00:57:47](https://stellar.expert/explorer/testnet/tx/662939b1271a16b3acd772ec37d1ca280cee37efa955c403f47f387736b111c4) | Repay 100 | 318s | Accepted | 130824.18 | 1308241802587 |
| [00:58:12](https://stellar.expert/explorer/testnet/tx/fb13b99ae414023670a869ea6a8e6e48415d20f86c22cb2fdf4d3f2b99172325) | Draw 35000 | 37s | Accepted | 165824.18 | 1658241696439 |

Feed price expired at 00:57:29 UTC. The refused draw and the next successful draw were 30 seconds apart.

Setup and funding · [upload](https://stellar.expert/explorer/testnet/tx/db585cfb3527ba0ad922cacc26b996d94fb35bb0edd131d9df48f0fee012f699) · [stock](https://stellar.expert/explorer/testnet/tx/10fbeee573a24921907150217dce93b09d0b1e718a884d192a92acbfc43a691f) · [stage](https://stellar.expert/explorer/testnet/tx/ed2935243b626214d4aa0cedae6053a08abe6265bfa1cc27973cc50c9a3fc883) · [admin](https://stellar.expert/explorer/testnet/tx/16b545fb4080cdb21ff88480b1f37439fe754ca0ff14ddcb677682d736e6a88d) · [open](https://stellar.expert/explorer/testnet/tx/10761c196bfda768183390d38f14db8fdac27f6029a5dc0ea8e17fea19261210)

Each outer transaction that records a refused request succeeds. The inner Blend submission fails. Check the lender's events, the borrower's tUSD balance and the number of debt shares. A rejected call cannot increase any of them. The dollar value of debt still accrues interest, so comparing two rounded debt amounts alone would be misleading.

The first 35,000 draw is returned while the feed is fresh. This restores the borrower's token balance before testing the same request during expiry. A separate 100 repayment during the hold reduces debt shares. The second price post was deliberately initiated for this experiment. Recovery timing includes the test operator's actions. The run is separate from the [advisory quote archive](QQQ-CYCLE.md) and the [five-session availability pilot](PILOT.md).

## Reproduce

Use Node 24. From the repository root run the following commands.

```sh
cd web
npm ci
npm run verify:qqq-pool -- --offline
npm run verify:qqq-pool
```

Offline replay decodes the recorded Soroban results, checks the order, amounts, age, debt shares and events. It does not establish ledger inclusion. Online verification checks the historical transactions against Horizon, matches their Soroban result hashes, validates the test asset, code and constructor arguments, checks the active oracle in Blend's pool configuration and reads the two QQQ post events via Stellar RPC. Network verification is subject to testnet resets and history retention.

To compare the fixture with the deployed code using the project's pinned Rust toolchain and Stellar CLI, run at the repository root.

```sh
stellar contract build --locked --package qqq-stage
npm run --prefix web verify:qqq-pool -- --wasm
```

To create a separate run, use `npm run --prefix web demo:qqq-pool`. This writes transactions on Stellar testnet with ephemeral accounts, uses Friendbot and purchases two batches with test USDC. It can take several minutes. The script records the new evidence in target. It does not replace the published recording. Run outside regular price publication and away from the :23 hourly refresh. An intervening price, a change of share count or a market move that changes the 35,000 or 50,000 outcomes can invalidate the intended sequence. The test borrower cannot transfer the demonstration to mainnet.
