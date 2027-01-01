# SplitProof in 50 seconds

[Play with English or Spanish captions](https://splitproof.cc/auctions.html#pitch) · [MP4](../web/public/splitproof.mp4)

| Time | What to verify |
| --- | --- |
| 00:00 | Two $3.50 loans share $4.90 of exit liquidity, leaving $2.10 uncovered in the rounded illustration. |
| 00:08 | [Recorded Blend positions](https://splitproof.cc/pools.html) at ledger 66,293,714. Group room exceeds 335 USDC. A’s own room is 8.8885411. |
| 00:20 | [Local curator decision](https://splitproof.cc/pools.html#history). A separate [Node consumer](../integrations/credit-desk) verifies the exported history against a trusted key and checkpoint. |
| 00:28 | [Distinct testnet market](../web/public/credit-desk.json). A 38% stress case sets the 1.9823040 tUSD limit for a synthetic borrower. The maker’s deposit is locked. |
| 00:33 | Ledgers 6548602–4 show a denied excess, an exact draw through the installed SDK and a denied replay. |
| 00:41 | Repayment and deposit release. [Verify all 11 transactions](https://splitproof.cc/pools.html#ticket). |

English narration using Julio M Cruz’s HeyGen voice. Dashboard captures show an internal exercise. The amounts and ledger numbers in the motion graphics reproduce recorded evidence.

What happens when two loans depend on the same buyer? You can't count the same $4.90 twice. I built SplitProof for Blend curators on Stellar. Look at these three real positions. Together, they have room for over $300. But this borrower can't even take ten. I can lower the amount, explain why, and sign my decision. Another app can check the math and my signature. Now watch a separate loan on Stellar testnet. We locked the buyer's funds and signed a limit. I asked for one tiny unit too much. Nothing moved. At the exact limit, I got paid. I tried again. Blocked. The borrower repaid the loan, and the buyer got every cent back. Check all eleven transactions yourself at SplitProof.cc.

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
