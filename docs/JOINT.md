# Two wallets compete for one exit

[Verify in the browser](https://splitproof.cc/sdk.html#joint) · [18 receipts](../web/public/pool-joint.json) · [Joint policy](../contracts/pool-policy/src/joint.rs) · [Testnet pool](https://stellar.expert/explorer/testnet/contract/CANGGBY2KHKUQYKTLVYYKU7IS5ZVIIVX2H2Y3HICEUE3B4RNCFYTEDUY)

The two accounts have separate keys, 0.08 tSPY collateral each and separate Blend positions. The test uses synthetic tokens, an unmodified vendored Blend v2.1 pool, a demo backstop and a dedicated Soroban administrator. The administrator can borrow only for the signing participant. Its joint build exposes no legacy draw method. The pool stays at status 4 between calls. Reopening within the operation, applying a fixed borrow request, closing the pool and checking the resulting debt are atomic. A failing postcondition rolls back the operation.

## Why one unit matters

Stellar path quotes for 0.0688494 and 0.1376988 SPY returned 4.6509106 and 4.8969057 USDC at 20:23:54 UTC. The SDK gives two individual passes for 3.50 and a combined rejection. Each cap floors the stressed output at 95%, then retains 90%, with a 70% loan-to-value ceiling. There are seven decimals per token. One lot covers at most 3.9765285, two cover 4.1868543.

Blend stores debt in shares. A’s principal of 3.50 converted back to **3.5000001** tUSD of debt at the next check. Subtracting principal would lend one unit too much. The contract converts each cap to shares rounded down, subtracts outstanding shares, converts the remainder back to test dollars rounded down and takes the smaller of individual and pool capacity. After settlement it checks the actual debt again. The SDK accepts outstanding debt values in dollars. For the replay use A’s measured debt, not original principal.

| Seconds from signed observation | Ledger evidence |
|---:|---|
| 9 | [A repeated witness did not reach quorum](https://stellar.expert/explorer/testnet/tx/295936b30e765ffac233aa811d7eb2ae64a503473bbec8df1913092fd42a2b57) |
| 14 | [Wallet A borrowed 3.50](https://stellar.expert/explorer/testnet/tx/2b76568b6eea1363d731ce6257695ed5a83b345b84d38c01bbd6993e9b5180a1) |
| 19 | [B was refused 3.50 although it fit individually](https://stellar.expert/explorer/testnet/tx/5aed0f86e834bcbb90f21706259fad0d3313c9b43db42d9d96d5e49537f32aa7) |
| 24 | [0.6868543 refused without opening the pool](https://stellar.expert/explorer/testnet/tx/53ff1d96fd690c39eeee0fe576c26782eb6e6677e469af68d0349943b56cc147) |
| 29 | [B authorized up to 3.50 with partial fill and received 0.6868542](https://stellar.expert/explorer/testnet/tx/9b77f6d38b4c1e0c044a78a04123108c33ee41c2b638aede018ddd2ba1f82692) |
| 34 | [Direct, allowance and flash borrowing stayed disabled](https://stellar.expert/explorer/testnet/tx/a86ae3f1ee24010e52823ffc83cb9d91e3955483bcd1a16eb5427ca491f261d2) |
| 69 | [The 60-second quote had expired](https://stellar.expert/explorer/testnet/tx/e8ca3e99966c4ca4b11ded3fad9f3eb629b84be941966523b1e70c0d8276fca1) |
| 74 and 79 | [B returned principal](https://stellar.expert/explorer/testnet/tx/58d492a648ca3ef587c25faad015202e278794853dce99afdab9d52df276be3b) and [A returned principal](https://stellar.expert/explorer/testnet/tx/85c6c694f7e176cc19bc95872dabe1b550102dcaca36d824f11312fc091fac29) |
| 89 | [A fresh quote let B borrow 3.50](https://stellar.expert/explorer/testnet/tx/fbb23a0c872e709946003dee31af7485b0b32d24ae9f0ad4662d3c034f1a82cc) |
| 94 and 99 | [B returned principal](https://stellar.expert/explorer/testnet/tx/3b21cbae44f48278c57c1233b53ac562b6b6389e795dfba83d73ffa485328ffd) and [the pool remained closed](https://stellar.expert/explorer/testnet/tx/eeb1673737ad5a0ef9d55ca81e098f500650b4311914ca05656d45b095c51a2a) |

Debt remaining after principal repayment was 0.0000004 tUSD due to rounding and accrual. The cap is checked on new debt. It cannot stop later interest accrual. The first and final transactions were 130 ledger seconds apart.

## Trust and scope

The publisher signs a single-lot tick including a digest of the entire signed report. Two distinct witness processes verify that report, re-read both routes, the stock reference and the share count, and sign the two amounts and timestamps with a deployment-specific domain. The contract checks all three signatures on each request. It requires the exact doubled quantity, quotes at most three seconds apart, a fresh reference and sufficient collateral in each account. Each request rereads Blend debt. The issuer does not guarantee execution. The local witnesses use the same host and upstream data. They are not independent operators. This test does not sell stock, reserve an actual bid or settle a liquidation.

## Reproduce

Use Node 24 from the repository root.

```sh
cd web
npm ci
npm run verify:joint -- --offline
npm run verify:joint
```

Offline checks cover the pinned WASM, case order, signatures, transfers, status changes, debt shares and SDK decisions. The online check adds transaction sources, ledger timestamps, result commitments, invocation arguments and deployed code. If public testnet history expires, the offline check alone does not prove inclusion.

To reproduce the binary with the pinned toolchain and Stellar CLI 30.1.0, start at the repository root.

```sh
cargo test --locked -p pool-policy --features joint
stellar contract build --locked --package pool-policy --features joint
mkdir -p target/joint
cp target/wasm32v1-none/release/pool_policy.wasm target/joint/
cd web
npm run verify:joint -- --offline --wasm
```

For a new deployment, run `node joint-test.mjs` from web after the build. The runner uses two ephemeral Friendbot accounts, writes a new file under target/joint and requires fresh SPY quotes in range. A changed market or elapsed ledger time may not reproduce this particular one-unit boundary. The public verifier deliberately checks the original recording.
