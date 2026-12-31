# Checking a proposed QQQ reserve

[Check Stellar mainnet](https://splitproof.cc/operators.html#listing-evidence). At ledger 66,277,747 a Blend pool could hold QQQ, but its only reserves were XLM, USDC and EURC. Its SEP-40 oracle priced all three and returned error #104 for QQQ. [Blend fixes the oracle at creation](https://docs.blend.capital/pool-creators/selecting-an-oracle). A curator considering a new pool can check coverage and stress-test the proposed collateral before launch. This check covers one pool. No production integration or customer is claimed.

## Stellar before launch

From `web`, run `npm ci` on Node 24, then `node stellar-reserves.mjs`. This simulates public reads without a wallet. Compare the current output with the [dated snapshot](../web/public/stellar-reserves.json). Read the pool's `get_reserve_list` and `get_config`, call the Stellar token's `authorized(pool)`, then ask the configured oracle for `lastprice(Stellar(asset))` for each reserve and QQQ. The snapshot is a record of RPC results, not signed proof of historical state. An error on an unlisted token does not indicate a fault in the existing pool. A quote alone does not establish freshness or liquidity.

Our next decision would be whether to pilot a separate pool with a curator. Require a fresh quote for every reserve, issuer authorization for the actual deployment address, a reliable share count reporter and a liquidity and liquidation plan before risking capital. [Horizon](../web/src/stellar-market.json) showed only 70 QQQ in one contract on Dec 30. Contract balances do not establish lending demand.

## Recovery

Two **Stellar testnet** pools recreated the balances of one external position using test tokens. Each returned a 35,000 draw before trying again. With a price aged 313 seconds against a 300-second limit, Blend refused the draw, left debt shares unchanged and allowed a 100 repayment. Each linked timestamp is UTC on December 31.

| Price update | Refused | Repaid | Next draw | Elapsed from refusal |
|---|---|---|---|---|
| Controlled refresh | [00:57:42](https://stellar.expert/explorer/testnet/tx/06a92c4b4b0d3bf6bb0386ecf6867a4e8d2c8b97867cd31eaca698206bef529a) | [00:57:47](https://stellar.expert/explorer/testnet/tx/662939b1271a16b3acd772ec37d1ca280cee37efa955c403f47f387736b111c4) | [00:58:12](https://stellar.expert/explorer/testnet/tx/fb13b99ae414023670a869ea6a8e6e48415d20f86c22cb2fdf4d3f2b99172325) | 30 s |
| Wait for shared feed | [01:20:07](https://stellar.expert/explorer/testnet/tx/3101d9a4dada19933e6d590b4f73a4fa761843752fd4aabae3b67ac0e7bfae7a) | [01:20:12](https://stellar.expert/explorer/testnet/tx/6db661a777044c9b793a2b7375b5a65de187b41b3bc66c7a143e16e4d8caafe0) | [01:23:32](https://stellar.expert/explorer/testnet/tx/7e4e537a698b1dd74b9d9e457fc784c137f6dfdfb96a9450118c483b3ac7976e) | 205 s |

The second runner observed a [separate price post](https://stellar.expert/explorer/testnet/tx/9eaebd062ca376ae72aef7ccba5fa648c4f8b38059a10745de18e1a7bdef8656) at 01:23:27 without requesting another refresh. The ledger establishes the transaction sequence. It does not establish who triggered the feed. Two successful recoveries cannot predict future latency.

[13 one-minute samples](../web/public/qqq-observations.json) cover 01:14:10–01:26:10 UTC. Seven samples returned estimates and six withheld them. No slots were missing. These signed advisory reports and the two loan runs are independent checks. This was an off-hours exercise. See [the session protocol](PILOT.md) for market-hours measurement.

## External loan sizes

The [issuer adjustment](https://robinhoodchain.blockscout.com/tx/0x5232150fd0aaa0ccf3d41394bd9f5f47d782c99f0bbc1462cd8e03a280b6ef21) on Robinhood Chain changed shares per QQQ token by about +0.1203% on December 22 at 01:15:53 UTC after 594 seconds of notice. We found no evidence that this small change caused losses.

We reduced [607 logs](../web/public/qqq-debt.json) of one Morpho Blue market from creation at block 118436360 through block 143745261, the first block at or after that timestamp. The 31 draws, 17 repayments, one liquidation and 558 interest updates yield **292,289.186766 USDG** in stored borrow assets and 291480930685201730 raw borrow shares. This excludes unposted interest. A [separate snapshot](../web/src/qqq-book.json) at block 150087022 had 10 debt positions totaling 252,456.93 USDG. Do not sum the balances or attribute them to Stellar.

`npm run judge -- --offline` checks the archive digest and arithmetic, replays both pools and verifies report signatures. `npm run judge` also checks Stellar receipts, reads the mainnet pool, downloads market logs, reconciles current debt and shares against contract storage and checks the session record. Public RPC history and rate limits can affect verification.
