# SplitProof · Full Orbit walkthrough

[Open the demo](https://splitproof.cc/?pitch=1) · [Check the QQQ run](https://splitproof.cc/operators.html?pitch=4#qqq)

The 84.8-second English presentation uses the following shots. The wallet sequence is a recording of an earlier interface. To reproduce the decisions today, choose Stock split on the home page. The default replay requires no signing. Testnet wallet use is optional.

| Time | On screen | What to notice |
|---|---|---|
| 00:00–00:15 | SanDisk split and two pools | Ten tokens now represent eighty shares. An old quote makes $7,193 look like $60,413. $4,000 was already outstanding. |
| 00:15–00:24 | Per-share price and count | Even two agreeing feeds can miss the count. An announced mismatch returns no quote. |
| 00:24–00:41 | Wallet recording on Stellar testnet | One $20,000 draw goes through. The protected pool refuses it and later lends $500. |
| 00:41–00:46 | Historical replay | Of 85 announced events, nine required review. These are software tests. |
| 00:46–00:58 | Stellar listing decision | The pool can hold QQQ, but does not list it. The loan size comes from a separate Morpho market on Robinhood Chain. |
| 00:58–01:13 | Test QQQ in Blend | The first draw is returned. While the quote is stale, another draw fails and repayment succeeds. The controlled refresh restores the quote. |
| 01:13–01:18 | Verify pool receipts | Select Manual refresh and click Verify pool receipts. Fourteen transactions match the two prices and the pool run. |
| 01:18–01:25 | Closing | Before you list a token, check what it represents. |

## Narration

A stock split made $7,000 of collateral look like $60,000. On Stellar testnet, one Blend pool approved $20,000 more. SplitProof blocked it. Each SanDisk token now held eight shares. The price was still yesterday’s.

Two feeds can agree on the price of a share. But how many shares are in one token? Our Stellar oracle waits until the price and share count line up.

I recorded this run on Stellar testnet. I sign with my wallet. Both pools run the same Blend code. One pays out. The other refuses.

After the update, $20,000 is still too much. But now the same borrower can take out $500.

We replayed 85 announced events. Nine needed human review.

On Stellar, this Blend pool can hold QQQ. It hasn’t listed it. For a new pool, the curator picks the oracle at launch. To size our test, we used real loans from Morpho on Robinhood Chain.

We copied one position into Blend using test tokens. Blend lent 35,000 test dollars. We paid it back. When the price expired, the same request failed. We could still repay $100. A fresh price restored borrowing.

Click once to check all 14 transactions against Stellar. No wallet required.

Before you list a token, check what it represents. Try splitproof.cc.

For questions, show the separate [market reconstruction and feed recovery](QQQ-DEBT.md) and the [signed observation protocol](PILOT.md).
