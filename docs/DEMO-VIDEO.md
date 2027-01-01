# SplitProof in 55 seconds

[Play with English or Spanish captions](https://splitproof.cc/auctions.html#pitch) · [Download the MP4](../web/public/splitproof.mp4) · [SHA-256](../web/public/pitch.sha256)

Julio M Cruz presents the product in English using his HeyGen avatar and voice. The figures and screenshots show an internal exercise. Testnet funds have no mainnet value.

| Time | What to verify |
| --- | --- |
| 00:00–00:16 | [One signed loan](UNDERWRITE.md) on Stellar testnet. At 38.01% stress the cap is too low. At 38.00% the order is admitted and pays once. [12 receipts](../web/public/underwrite.json). |
| 00:16–00:28 | Two $3.50 requests share one $4.90 buyer. The rounded illustration leaves $2.10 uncovered. |
| 00:28–00:32 | [Change only joint sale proceeds](CURATOR.md) using three archived Blend positions. At −45%, the model offers B 53.4448539 USDC instead of 100. This is a simulation. |
| 00:32–00:40 | [Four matched auctions](https://splitproof.cc/auctions.html#commitments). 22 transactions. Debt transferred to the backstop fell from 2.2050004 to zero tUSD at the cost of issuing 40.19% less credit. |
| 00:40–00:46 | [Read-only review](https://splitproof.cc/pools.html#proposal). A separate 10 USDC request for borrower A. The issuer signs a proposal, the local reviewer can sign a decision and a second app can verify it. |
| 00:46–00:55 | Enforcement in the managed testnet market only. Run `node verify.mjs` from a checkout with Node 24+ and npm. |

## Narration

This loan has a valid signature. Watch what happens on Stellar testnet. Soroban recalculates the limit and says no. Lower the stress by one basis point, and the same request passes. We get paid once. Try again, and nothing moves. Why would a Blend curator want this? Imagine two loans of $3.50 each. The same buyer has $4.90. Even with a perfect price, you're $2.10 short. I built SplitProof to catch that gap before lending. In four testnet liquidations, we cut the debt passed to the backstop to zero. The tradeoff? Forty percent less credit. Check real Blend positions on mainnet without a wallet. Verify a signed decision in your own app. We enforce the limit in our testnet pool. One command checks all 34 transactions. Try it at SplitProof.cc.

## Archive · earlier price-feed tour

[Open the demo](https://splitproof.cc/?pitch=1) · [Check the QQQ run](https://splitproof.cc/operators.html?pitch=4#qqq)

The 86.9-second English presentation uses the following shots. The wallet sequence is a recording of an earlier interface. To reproduce the decisions today, choose Stock split on the home page. The default replay requires no signing. Testnet wallet use is optional.

| Time | On screen | What to notice |
|---|---|---|
| 00:00–00:16 | SanDisk split and two pools | Ten tokens now represent eighty shares. An old quote makes $7,193 look like $60,413. $4,000 was already outstanding. |
| 00:16–00:25 | Per-share price and count | Even two agreeing feeds can miss the count. An announced mismatch returns no quote. |
| 00:25–00:42 | Wallet recording on Stellar testnet | One $20,000 draw goes through. The protected pool refuses it and later lends $500. |
| 00:42–00:47 | Historical replay | Of 85 announced events, nine required review. These are software tests. |
| 00:47–00:58 | Stellar mainnet | One Blend oracle priced all three reserves. For unlisted QQQ it returned error #104. Check the proposed assets before choosing an oracle. |
| 00:58–01:15 | Test QQQ in Blend | The first draw is returned. While the quote is stale, another draw fails and repayment succeeds. The controlled refresh restores the quote. |
| 01:15–01:20 | Verify pool receipts | Select Manual refresh and click Verify pool receipts. Fourteen transactions match the two prices and the pool run. |
| 01:20–01:27 | Closing | Before you list a token, check what it represents. |

## Narration

On Stellar testnet, one Blend pool lent $20,000 more. That left $16,807 uncovered. SplitProof stopped the loan. After a stock split, it used yesterday’s price for 8× as many shares.

Two feeds can agree on the price of a share. But how many shares are in one token? Our Stellar oracle waits until the price and share count line up.

I recorded this run on Stellar testnet. I sign with my wallet. Both pools run the same Blend code. One pays out. The other refuses.

After the update, $20,000 is still too much. But now the same borrower can take out $500.

We replayed 85 announced events. Nine needed human review.

We checked a Blend pool on Stellar. Its oracle priced all 3 reserves. For QQQ, it returned an error. That’s why curators must test every asset before locking in the oracle.

We copied a loan from Robinhood Chain into Blend with test tokens. Blend lent 35,000 test dollars. We paid it back. When the price expired, the same request failed. We could still repay $100. A manual price update restored borrowing in 30 seconds.

Click once to check all 14 transactions against Stellar. No wallet required.

Before you list a token, check what it represents. Try splitproof.cc.

For questions, show the separate [market reconstruction and feed recovery](QQQ-DEBT.md) and the [signed observation protocol](PILOT.md).
