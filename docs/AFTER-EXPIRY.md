# One funded bid after the admission window closes

[Open the two outcomes](https://splitproof.cc/auctions.html#after-expiry) · [Contract](../contracts/committed/src/lib.rs) · [Verifier](../web/src/renewal-proof.ts)

## Four experiments, four records

| Scenario | Transactions | WASM | Evidence |
|---|---:|---|---|
| Matched control and protected pools with four auctions | 22 | 0e23b052 | [First benchmark](COMMITMENTS.md) |
| Renewal, expiry, then voluntary repayment before any auction | 16 | 7fb230c5 | [First renewal](RENEWAL.md) |
| Renewal, expiry, two auctions and two fills | 19 | 7fb230c5 | [Liquidation](../web/public/liquidation.json) |
| Renewal, expiry, two auctions and two full repayments | 18 | 8ad5ebb3 | [Rescue](../web/public/rescue.json) |

All four records use controlled accounts on Stellar testnet. The last two use new contracts and separate deposits. The 19-transaction run uses the **same compiled program** as the 16-transaction run. [Compare full program hashes](../web/public/wasm/SHA256SUMS). Earlier versions on testnet cannot be changed by building a new WASM.

## Liquidation

In one pool, a buyer transferred 4.8969057 tUSD. Borrower A drew 2.0934270. The buyer extended the expiry from ledger 6,547,253 to 6,547,277. Changing the terms invalidated the initial approval. Two new signatures authorized a second draw after counting A’s debt. Two separate signing jobs ran under one GitHub administrator in each round.

We shortened admission to 36 ledgers and renewed to 60 ledgers from posting. The first audit after expiry recorded two outstanding loans. The lender then opened two full Blend auctions against a synthetic price drop. Each liquidator was a different test account. The program supplies 10 test dollars in temporary working capital per fill. The faucet does not fund the buyer’s order. A production liquidator would need its own working capital.

| Check | A | B |
|---|---:|---:|
| Auction opening to fill | 875 s | 875 s |
| Cash paid to pool | 2.0934272 | 2.0934272 |
| Remaining escrow | 2.7667545 | 0.6366033 |
| Backstop debt added | 0 | 0 |

The pool received 4.1868544 tUSD in total. The buyer received 0.1197978 tSPY and paid 4.2603024 tUSD from escrow. The remaining 0.6366033 tUSD returned to the buyer 900 seconds after the expiry audit. Buyer spend and cash repaid to the pool differ because the liquidators receive the bid proceeds. The verifier checks the authorization sources, amounts, loan and auction events, collateral delivery, cash movements, signatures and final zero balance.

| Step | Stellar testnet | Since upload |
|---|---|---:|
| upload | [Ledger 6547214](https://stellar.expert/explorer/testnet/tx/48ccaa2fbe73364182fa6b8305d56e892113ed994d2c885121f0184360dd9f55) | 0 s |
| guarded-create | [Ledger 6547215](https://stellar.expert/explorer/testnet/tx/40b89a6a22457ab5bad965731e0c6755c2928d0527e7fd9e916af17d05e5eb03) | 5 s |
| guarded-seed | [Ledger 6547216](https://stellar.expert/explorer/testnet/tx/d140a6643d491a7118f205f51a582e2b77851b2bbcfdf873c1a7fa6d1713c6e4) | 10 s |
| guarded-post | [Ledger 6547217](https://stellar.expert/explorer/testnet/tx/6401c5e3d4dd8f9361fc20a946b4c1d7266f677db1c835308b36a8aa36fac933) | 15 s |
| guarded-certify | [Ledger 6547224](https://stellar.expert/explorer/testnet/tx/640a42ae5666392faeb0d9d3e0951e36f00901f7530e43ff933618d9cf488f81) | 50 s |
| guarded-draw-first | [Ledger 6547225](https://stellar.expert/explorer/testnet/tx/b4420c493b9e87d5a13f99d39b4a3171221420febff6c41afada0460f24f7275) | 55 s |
| guarded-renew | [Ledger 6547226](https://stellar.expert/explorer/testnet/tx/cbe552b8a548fe224c2e8859a8574a09651bc2c3e2419c7c62702932ae9cd5df) | 60 s |
| paused | [Ledger 6547227](https://stellar.expert/explorer/testnet/tx/c3d05301925a70d071da917b038ad83fac90553504d8f434485062908861b6d4) | 65 s |
| guarded-recertify | [Ledger 6547234](https://stellar.expert/explorer/testnet/tx/ff1f2b5fcf46c498495acea8b6aa63423fcd6fe0abc7cc1b5e5374d63118db2c) | 100 s |
| guarded-draw-second | [Ledger 6547235](https://stellar.expert/explorer/testnet/tx/f8676b04d5a2533a3d18a1c6ab613e5b7ba3377e6643dc7523b549bb2a89ed4d) | 105 s |
| expired | [Ledger 6547278](https://stellar.expert/explorer/testnet/tx/75ad7d2cdd09f38f47c7d9ecaad9597ea2dec504d665cff9575e84b30f060cf2) | 320 s |
| guarded-start-first | [Ledger 6547279](https://stellar.expert/explorer/testnet/tx/61a2c4c1690fe750a5b452007e5d06d29b3c8ada77b6de3ece470b97bc6be2de) | 325 s |
| guarded-start-second | [Ledger 6547281](https://stellar.expert/explorer/testnet/tx/2368edc8a415d3fd71c681d543fd370b4a4ccd80ce1b499d2d30827b1165cdbd) | 335 s |
| guarded-fill-first | [Ledger 6547454](https://stellar.expert/explorer/testnet/tx/3ac2a142fe97c9628c137b7833a9703fab9954a1b7a40bc0a9194db697081ecc) | 1200 s |
| partial | [Ledger 6547455](https://stellar.expert/explorer/testnet/tx/9530863e423b981024c0bf803bf19458f7cd6666e9dd40025f5058e0f78a73ed) | 1205 s |
| guarded-fill-second | [Ledger 6547456](https://stellar.expert/explorer/testnet/tx/f9fd26893c5d92163969606119ae68e772bdacb4c2fa803e3bb55a37202ba9fd) | 1210 s |
| settled | [Ledger 6547457](https://stellar.expert/explorer/testnet/tx/aa5f47cbf2941ab1d199d0610d141402076d431928b5ae8c103c0cc7c3626690) | 1215 s |
| guarded-release | [Ledger 6547458](https://stellar.expert/explorer/testnet/tx/e35e00b48d4fccbf4f72051c72986fbdd8158de3b39309ed540154c2ba970636) | 1220 s |
| closed | [Ledger 6547459](https://stellar.expert/explorer/testnet/tx/3732dbf4489736275271ae602b9972de3366a2953b0eba878a86294fc31fe26b) | 1225 s |

## When a borrower can pay after an auction opens

The optional **rescue** build allows the borrower to submit full repayment, request 9 to delete that borrower's auction and collateral withdrawal together. Only the borrower can authorize it. A short payment rolls back. After the first payment the deposit stayed locked. After both payments it returned in full, 30 seconds after the expiry audit. No sale occurred. The testnet cancellations took place while auctions were active. Separate local tests exercise the same path one ledger after opening and at offsets 400 and 401. No testnet transaction is claimed at those later offsets.

Neither build guarantees a timely fill. The rescue build still needs a solvent, willing borrower. Without a fill or a full payment, the escrow can remain locked. These are protocol tests, not live credit offers.

| Step | Stellar testnet | Since upload |
|---|---|---:|
| upload | [Ledger 6547249](https://stellar.expert/explorer/testnet/tx/a828e9f214b33130f04cd6ec04a94bc58acb6e4a4fe84d42679a829773d66d90) | 0 s |
| guarded-create | [Ledger 6547250](https://stellar.expert/explorer/testnet/tx/645d8a271a0d0f27c5a8169a3116e915ead7687f631eaa03e4e853244bec0592) | 5 s |
| guarded-seed | [Ledger 6547251](https://stellar.expert/explorer/testnet/tx/5c10970ddb8786cebbcac32f2c83cb75e98b59d59687ca58e6409da0026e4513) | 10 s |
| guarded-post | [Ledger 6547252](https://stellar.expert/explorer/testnet/tx/f01031f7aea39a9616b5b87a53a5b258bccb68f3e7198984ee80e3fccd11c6ed) | 15 s |
| guarded-certify | [Ledger 6547260](https://stellar.expert/explorer/testnet/tx/3f1f3c16ec0b56b560034159c15ab86d6c8d3b41bdacf8372b86f4a5fb2a2e1c) | 55 s |
| guarded-draw-first | [Ledger 6547261](https://stellar.expert/explorer/testnet/tx/6e57db8403b00fa3ac44914069e7b643d87ae4c7580a826e81eda0c8e4c2b663) | 60 s |
| guarded-renew | [Ledger 6547262](https://stellar.expert/explorer/testnet/tx/42623d5d9cb76fe6cb4730ac46a0de72108263fb12cc3e9721b68111ef004fa4) | 65 s |
| paused | [Ledger 6547263](https://stellar.expert/explorer/testnet/tx/3aeaa232ee5c7ecaa1d1b4e45218308cef713d2f6ce685ead1c265a61b632f98) | 70 s |
| guarded-recertify | [Ledger 6547271](https://stellar.expert/explorer/testnet/tx/ad924ff4af6e320bec0823a9cfba20c47c240edf9dd4a3c1a7daea9843e35b4f) | 110 s |
| guarded-draw-second | [Ledger 6547272](https://stellar.expert/explorer/testnet/tx/c73fb691155bb30ad17be9af383cb48734cdb2760b1fbb2089265799cb56a20b) | 115 s |
| expired | [Ledger 6547314](https://stellar.expert/explorer/testnet/tx/da7622c03eb3d030b49c9beb489ea3ec1a72ee9476bcf8c7927c310faee13d19) | 325 s |
| guarded-start-first | [Ledger 6547315](https://stellar.expert/explorer/testnet/tx/5934fbd175799761904a3084fe94fb017f9ff75712ec084707e068fd94d5d44b) | 330 s |
| guarded-start-second | [Ledger 6547316](https://stellar.expert/explorer/testnet/tx/834d8d02c38223c1c4c817e9512c6b61f63bd8372311c4d853a1e7b6d4af692e) | 335 s |
| guarded-repay-first | [Ledger 6547317](https://stellar.expert/explorer/testnet/tx/2d34c587d8439f1cfeaa357003ad0e5623389828904b7363a202e13511119309) | 340 s |
| partial | [Ledger 6547318](https://stellar.expert/explorer/testnet/tx/b23999bcdcf1fe8d6e8eded4dcd065d7b061f9ef3972b316f2f036d41105f104) | 345 s |
| guarded-repay-second | [Ledger 6547319](https://stellar.expert/explorer/testnet/tx/dffe4e5100632c2db197ce6218b9c52e4e28a328ffebd377f85db2c9299326dc) | 350 s |
| guarded-release | [Ledger 6547320](https://stellar.expert/explorer/testnet/tx/981a1803f4a003621a36b57c8dec6deed6a9ef096999c425f5d73ab071fa5613) | 355 s |
| closed | [Ledger 6547321](https://stellar.expert/explorer/testnet/tx/7c28fdb4dc75862c3a9f5d82a486fedbfa0c0e2b319b635e4a063d738e878f57) | 360 s |

## Check the saved evidence

From the repository root with Node 24, no secrets or wallet needed.

```sh
cd web
npm ci
npm run verify:liquidation -- --offline
npm run verify:rescue -- --offline
npm run verify:liquidation
npm run verify:rescue
```

Online verification additionally reads Horizon and deployed code. Append `-- --jobs` to an online command to check the signing jobs with an authenticated GitHub CLI while logs are retained. The recorded responses are still usable offline after a reset, without independently proving inclusion in the network.

## Build and test

Use a separate checkout of [a060834](https://github.com/JulioMCruz/SplitProof/tree/a060834) to reproduce the two historical WASM hashes below. The new ticket feature changes the compiled program. New renewal and rescue trials use the checksummed archived programs. For the current ticket build see [the testnet instructions](TICKETS.md).

```sh
make build
cargo test --locked -p committed
cargo test --locked -p committed --features rescue
stellar contract build --locked --package committed --features rescue
cmp target/wasm32v1-none/release/committed.wasm web/public/wasm/rescue.wasm
stellar contract build --locked --package committed
cmp target/wasm32v1-none/release/committed.wasm web/public/wasm/renewal.wasm
```

Only for a new experiment, use `npm run demo:liquidation` or `npm run demo:rescue` in web. Each creates disposable Friendbot accounts and needs working testnet dependencies, Node 24, Stellar CLI 30.1.0 and rights to dispatch the witness workflow. Forks must configure their own repository in the runner and job checker. The rescue runner uses the packaged rescue WASM. Allow about 21 minutes for expiration and two economic fills. Results are written under target, without replacing published receipts.
