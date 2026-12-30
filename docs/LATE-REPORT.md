# A late split report on Stellar testnet

On December 30, 2026, two isolated Blend v2 pools each lent $4,000 against ten test tokens. An 8-for-1 split changed the price per share to $89.91. The source was a test fixture on Stellar. The registry continued to say one share per token. Both pools valued $7,192.80 of collateral at $899.10 and rejected an extra $100. The same wrong value was still visible at +60 seconds.

Using [the operator comparison](../web/src/watch.ts) with a 60-second poll interval, a local observer first saw 8 vs 1 at **+56.7 seconds**. Its observation uses the computer clock against ledger time. This was one scheduled check after a match, followed by a separate check after reporting. It was an advisory signal. Neither the alert nor its timestamp is a transaction.

The report arrived at **+125 seconds**. SplitProof withheld the price within that transaction because it had no pre-split mark. At +130 seconds the control issued $100 and the guarded pool withheld it. Both counts matched by then. The scripted guardian confirmed 8 × $89.91 at **+190 seconds**, ending a **65-second pause**. Both pools issued $100 **5 seconds later**. Final debts rounded to whole test dollars were $4,200 and $4,100 respectively.

## Receipts

Every UTC link opens one transaction. Offsets use Stellar ledger close times relative to the share price change. The fourth column measures local wall time from the start of preparation through observed confirmation, including retries. The deliberate waits targeted 120 seconds after the price change and 60 seconds after the report. These intervals are specific to one exercise and do not estimate real reporter or guardian response times.

| UTC | Ledger | Offset (s) | Client (s) | Action or result |
|---|---:|---:|---:|---|
| [19:15:12](https://stellar.expert/explorer/testnet/tx/c31724a7b453a2cca42537c240b5ee693ab12aeb9d4cee5fa528a4e6c9d1dd92) | 6526890 | -30 | 5.248 | Upload isolated stage |
| [19:15:17](https://stellar.expert/explorer/testnet/tx/6e295e00bda1d0e9906105b3a3cf2ae1f88fc2db6ddaa27f81bb2a06bdcd2e29) | 6526891 | -25 | 5.211 | Issue test SNDK |
| [19:15:22](https://stellar.expert/explorer/testnet/tx/7ba0076577b8e08c7120b1905ab7d5d60750cd72a495f05ad0f17c1cbed71152) | 6526892 | -20 | 5.227 | Create the stage |
| [19:15:27](https://stellar.expert/explorer/testnet/tx/0c68aee6c1fdfb88c5b5bfda702ba6dd569e09cd01a687687497bb9cfc7426e8) | 6526893 | -15 | 4.192 | Set stock admin |
| [19:15:32](https://stellar.expert/explorer/testnet/tx/b3e401fd5b8775a029e7be97a629fc5fd094520f8054e32bd8ea5a2229d8ba6e) | 6526894 | -10 | 5.505 | Open two Blend pools |
| [19:15:37](https://stellar.expert/explorer/testnet/tx/69cc5898ece71550a3b08f233703b5372621148e883d1d87f14a4e9414fd478c) | 6526895 | -5 | 5.295 | Both quote $755.16 per token |
| [19:15:42](https://stellar.expert/explorer/testnet/tx/98416fda06d7c65e91f17b805b36553595424d1a501c4dc5c2433cb513bb4486) | 6526896 | +0 | 4.271 | Share price changes to $89.91, count remains one |
| [19:15:47](https://stellar.expert/explorer/testnet/tx/baed5a4ac626dcca637da6c59b73dc88f0367483174967f46ca4a102dfa59293) | 6526897 | +5 | 5.288 | Both refuse $100 (1205) |
| [19:16:42](https://stellar.expert/explorer/testnet/tx/3d606ed0ed4bd4985e58cf5e10c3b20dfd3454a47066e7bc49b7dd2313174c57) | 6526908 | +60 | 4.272 | Both still quote $89.91 |
| [19:17:47](https://stellar.expert/explorer/testnet/tx/0843cd048fd9316bde604154cf5c98280e7a667f9c4b2d34597c342a9d282117) | 6526921 | +125 | 6.324 | Registry changes to eight, SplitProof returns no price (status 4) |
| [19:17:52](https://stellar.expert/explorer/testnet/tx/c822cfe2145fdf7e9284db2274ba81ac7584324fbcc0e805ea9ae239ba6a2f39) | 6526922 | +130 | 4.273 | Control lends $100 (0), SplitProof refuses (1) |
| [19:18:52](https://stellar.expert/explorer/testnet/tx/c112d21974c0071244028a89596928f3898222a8bb79796320f7d0c1d5f62fa0) | 6526934 | +190 | 6.343 | Guardian lists at $719.28 per token |
| [19:18:57](https://stellar.expert/explorer/testnet/tx/e55510168c32e014f57b1c1e41a9a7ae56996b67abfb83da618ebb6c4e6c3233) | 6526935 | +195 | 4.273 | Both lend $100 (0) |
| [19:19:02](https://stellar.expert/explorer/testnet/tx/51ac4e9a636954750913141003f64dbdb3b395eaf5f6e12ea4a00c4381352cfc) | 6526936 | +200 | 5.264 | Read final debts and prices |

A successful outer call can contain two declined loans. [The verifier](../web/src/late-check.ts) checks the ordered calls, testnet account, deployment inputs, ledgers, times and the saved return values and events against Horizon. The [recording](../web/src/late-run.json) preserves the results even if testnet resets. Live verification requires the history service to retain the transactions. The public stock demo and its oracle were left unchanged.

## Reproduce

From the repository root with Node 22.18 or newer, run the first three commands to verify. The last two create a fresh isolated testnet run using the Stellar CLI (tested with 30.1.0), Rust with wasm32v1-none, testnet Friendbot and the code referenced by [testnet.json](../deployments/testnet.json). The account key exists only in memory. The script prints a new recording path. Use it in the final command.

```sh
cd web
npm ci
npm run verify:late
npm run demo:late
npm run verify:late -- ../target/late/ACCOUNT.json
```

Stage WASM SHA-256 `8813de9532a52533705a8bc93c8b47ae8f4f658abe77a615fa93bea516d18aa1`. Only the [isolated stage](../contracts/demo-stage/src/lib.rs) uses the late-demo feature. It acts as test reporter and guardian for this run. The test does not establish independent participants, live market demand or safe operation when both sources miss a split. [Compare the missing report locally](OPERATORS.md#compare-a-missed-report-locally).
