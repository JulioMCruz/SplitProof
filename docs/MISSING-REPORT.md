# What happens if nobody updates the share count?

On Dec 30, 2026, we ran two comparisons in four isolated Blend pools on Stellar testnet. Each pair used identical test collateral and loans. A disposable account created a test asset named DRILL. The stage supplied hypothetical price paths. No actual stock trade, user or outside reporter was involved.

## One reverse split and no new report

The first pair started with $4,000 debt against ten test tokens worth $755.16 each. Both pools rejected an extra $20,000. At +15 seconds we multiplied the share price by eight. Our fixture defines the new count as one eighth of a share per token. That count was **never written to the registry**. Both pools saw $60,412.80 instead of $7,551.60 while the original confirmation remained fresh.

The ordinary multiplier allows confirmations up to a day old. We set SplitProof's existing `max_count_age` rule to 60 seconds for this run. At +65 seconds the count was unchanged and SplitProof withheld its quote. At +70 seconds the control issued $20,000 while the protected pool refused the same request. Both outcomes appear in the same confirmed transaction. At +75 seconds the control's debt was about $24,000 and the protected debt about $4,000. At +80 seconds the borrower repaid $100 in the protected pool, bringing its debt down to about $3,900.

**Limits of the result.** This is a comparison of freshness policies. Another oracle with the same time limit could also pause. The expiry clock starts at the last registry confirmation. It does not detect a split by itself. At exactly 60 seconds the quote remains available. A [local negative control](../contracts/demo-stage/tests/stage.rs) demonstrates that an early request can go through on both sides. A repeated incorrect confirmation can renew the exposure. Expiry can also block ordinary borrowing or delay liquidation when data is unchanged. The [QQQ listing](POOL-WIDGET.md) uses six hours. The stale loan in this fixture does not represent measured losses or avoided losses.

## A separate price decline with fresh counts

The second pair started with $1,900 debt per pool and ten test tokens. The count stayed fresh as the share price fell from $290.23 to $226.37. A 20% price guard withheld the price. SplitProof kept quoting. Blend opened the liquidation auction on that side. This is an auction opening, not a completed sale.

## Verify or reproduce

In `web` with Node 22.18+ run `npm ci` then `npm run verify:missing`. The [verifier](../web/src/missing-check.ts) checks the [recording](../web/src/missing-run.json) against the public testnet history. It checks the account, sequence of calls, ledgers, timestamps, deployment inputs, committed return values and events, loan decisions, balances and auction state. The source ratio of ⅛ is a scripted assumption. No third party attests to that value. A testnet reset or history pruning can make live verification unavailable.

To create a new pair for each scenario run `npm run demo:missing`. Use Rust with wasm32v1-none and Stellar CLI 30.1.0. This uses Friendbot, a new in-memory account and the testnet code in [the deployment manifest](../deployments/testnet.json). The command prints a recording path. Pass that path to `npm run verify:missing -- ../target/missing/ACCOUNT.json`. New ledgers and times will vary. Keep each run separate. Never replace the original evidence with a partial run.

Stage WASM SHA-256 `c5235f6dee8ff77afa03bc5d910a6fbd2481021b08bf16ff745f4eaa9975ae05`. The [missing-demo feature](../contracts/demo-stage/src/lib.rs) applies only to this stage. The oracle and Blend binaries come from the existing stock demo. From the repository root run `make build` then `cargo test --locked -p demo-stage --all-features` for the boundary tests.

## All 17 receipts

UTC links open the explorer. Offsets are from the first count confirmation. Client time is preparation through observed confirmation, including retries. The second pair gets its own count at +85 seconds.

| UTC | Ledger | Offset (s) | Client (s) | Result |
|---|---:|---:|---:|---|
| [19:28:27](https://stellar.expert/explorer/testnet/tx/b1010ececb4c9160b9b8f7270f6514c71efb3bb3c56ed4fb74d4684d38749f9d) | 6527049 | -20 | 5.349 | Upload stage WASM |
| [19:28:32](https://stellar.expert/explorer/testnet/tx/8a146fbe7e9662139071cfb8f1fd0143c11ce82dc23ba5fbd5a3d446aa28bf40) | 6527050 | -15 | 4.208 | Create DRILL test stock |
| [19:28:37](https://stellar.expert/explorer/testnet/tx/72647b93dc13c389d79ce23f40506c3ef864a340c3212792d8d3899a4701ad68) | 6527051 | -10 | 4.214 | Deploy isolated stage |
| [19:28:42](https://stellar.expert/explorer/testnet/tx/0c1f591cd30e8ecc4184cb98ebc0ae1cd91f86d43a79a3fb19b92fc18b7959b5) | 6527052 | -5 | 4.245 | Assign test issuer |
| [19:28:47](https://stellar.expert/explorer/testnet/tx/a6e3808f66b018c07fd788919ef4f94ccb5e711c43b13c9ac9188043698f89f3) | 6527053 | 0 | 5.504 | Open two loans and confirm one share |
| [19:28:52](https://stellar.expert/explorer/testnet/tx/52a1ec8ae09fb2b86836b5d2939de0643e337c2a70a9896b975ecb9fe05305bc) | 6527054 | 5 | 5.328 | Both pools quote $755.16 |
| [19:28:57](https://stellar.expert/explorer/testnet/tx/4c303a2530e438bad42d72d64c19d004c5e66dbb3a2f7310409d5e085ccd5981) | 6527055 | 10 | 4.313 | Both decline $20,000 (1205) |
| [19:29:02](https://stellar.expert/explorer/testnet/tx/274ecb658f6a179b3a7b40bf77b49c3f8dfa8c3de5f0ae66ba3c5aa8e2091b4b) | 6527056 | 15 | 5.328 | Simulate a 1-for-8 reverse split. The price changes alone. |
| [19:29:52](https://stellar.expert/explorer/testnet/tx/514814c9177bb7e9c68cdba01acac89c7eb3c7e18e544b36549453a8fff40b03) | 6527066 | 65 | 5.322 | Same confirmation time. SplitProof status 9. |
| [19:29:57](https://stellar.expert/explorer/testnet/tx/6ab536e6afe3c497cb1f28e08e71d75301be8177c3a120f2d6a9f22cbb09f25f) | 6527067 | 70 | 4.262 | Control lends $20,000 (0). SplitProof refuses (1). |
| [19:30:02](https://stellar.expert/explorer/testnet/tx/28f1bd56c904f5b648749c04abe26f5b960ac54399bd0741bedb461f9f79a378) | 6527068 | 75 | 5.315 | Check debt of $24,000 vs $4,000 |
| [19:30:07](https://stellar.expert/explorer/testnet/tx/3ca7e624850134f49f339785ff22fa43b12b90de04bdf38f346e291a007dbd14) | 6527069 | 80 | 5.339 | Repay $100 while paused |
| [19:30:12](https://stellar.expert/explorer/testnet/tx/b3a2eb048e5c37514ba030137fd6b226ddd5e4c9521fc6fc0fad2d016ae08472) | 6527070 | 85 | 4.392 | Fresh pools with 20% guard vs SplitProof |
| [19:30:17](https://stellar.expert/explorer/testnet/tx/6c76a62b9ebddd76a1d4ab65856dc0ba224b4a745ff4fcd92922bbba9ed08d1b) | 6527071 | 90 | 5.227 | Share price falls from $290.23 to $226.37 |
| [19:30:22](https://stellar.expert/explorer/testnet/tx/9817d214b73112e439d20c7972046583d05b25eb5c4dfd3c42c7f7b2bb3d58b0) | 6527072 | 95 | 5.337 | Guard pauses. SplitProof quotes the lower price. |
| [19:30:27](https://stellar.expert/explorer/testnet/tx/f847c7106ce1fd1e26c754e2512fbe7774429a2968e5adc20f8ddf47ed231198) | 6527073 | 100 | 5.314 | Control refuses the auction. SplitProof allows it. |
| [19:30:32](https://stellar.expert/explorer/testnet/tx/b54b5ef63403babed087fc60e1f1cb3dc9dbcd305cc05caa1074f69dbbd87ff7) | 6527074 | 105 | 4.308 | Confirm liquidation in the guarded pool only |
