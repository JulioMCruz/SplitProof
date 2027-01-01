# SplitProof · Full Orbit walkthrough

[Current 58-second pitch](https://splitproof.cc/auctions.html#pitch) · [Video file](../web/public/splitproof.mp4)

The English narration uses a HeyGen rendering of the creator’s voice. The opening asks whether one buyer can cover both loans. At 00:08 the screen shows a separate read-only check on Blend Fixed v2.1. At 00:11 the film switches to controlled testnet pools. At 00:45 the renewed order settles in a separate 19-transaction test. At 00:50 we return to the original 22 receipts. [Timeline and totals](AFTER-EXPIRY.md).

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
