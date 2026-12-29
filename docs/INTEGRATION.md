# Use it in a Blend pool

This is for a fund. For a stock, see [SPLITS.md](SPLITS.md#use-it-in-a-blend-pool), or type `make pool` to open one on testnet.

One vault for the fund, one SplitProof for its price, and a new pool that uses both. A Blend pool cannot change its oracle later, so this is for new pools. With `FUND` as the fund's asset contract and `FEED` as a [SEP-40](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md) feed with the value of a share and the price of the dollar:

```bash
# 1. The vault. The fund's issuer approves its address, like any other holder.
stellar contract deploy --wasm-hash 6ef4041abceff91a4a60bbb9ce6bd6c414585765fbe5eae1484fe5db2f450fe8 \
  --source guardian --network testnet --alias vault \
  -- --fund $FUND --announcer guardian --night 113299490000000 --name "Fund vault" --symbol vFUND

# 2. SplitProof in front of the feed, and the vault in its list. The feed needs a value newer than the vault.
stellar contract deploy --wasm-hash cbda22598fc1ae41681d534719c5d3438db8115405d421acf793e2c09f8865e1 \
  --source guardian --network testnet --alias splitproof -- --guardian guardian --feed $FEED
stellar contract invoke --id splitproof --source guardian --network testnet -- list \
  --token vault --feed_asset '{"Other":"FUND"}' --source '"Vault"' \
  --rules '{"close_before":21600,"max_move_bps":200,"max_price_age":86400,"max_mark_age":86400,"max_count_age":86400,"watch_for":259200}' \
  --expected '{"multiplier":"1000000000000000000","price":"10000000"}'

# 3. The pool, with 1,000 test dollars to lend.
ORACLE=splitproof COLLATERAL=vault SOURCE=guardian ./scripts/pool.sh
```

`night` is what a share pays each night, with 18 decimals, and `expected` is what the guardian checked outside the network: one share per token, and its value with the decimals of the feed, here $1 with 7. The contract refuses it when it is more than 2% away. [DESIGN.md](DESIGN.md#choosing-the-rules) explains each rule.

## A crash on the day of a dividend

Choose the loan limit for a week without liquidations. If the fund really crashes on the day of a dividend, there is no price until the dividend arrives and the guardian opens it, or until a week after that day. Until then the size of the loan is what covers the lender.

[`dividend.rs`](../contracts/oracle/tests/dividend.rs) measures it with $1,000,000 of TECHX, which falls for real on top of its dividend of 4.77%, all at once and in steps of 5%:

| Loan | Real fall it covers | Debt not covered at a fall of 20%, Blend alone | With SplitProof | With SplitProof, and the dividend never arrives |
|---|---|---|---|---|
| 70% | 25% | $0 | $0 | $0 |
| 75% | 20% | $0 | $0 | $0 |
| 80% | 15% | $38,032.02 | $987.96 | $39,887.50 |
| 85% | 10% | $88,032.02 | $51,165.91 | $90,191.06 |

- **When the dividend arrives,** less of the debt is left without cover than in Blend alone, because the new shares stay with the loan.
- **When it never arrives,** it is the same as in Blend alone, plus a week of interest.
- **When the value keeps falling during that week,** Blend alone can sell on the way down, and SplitProof cannot. The loan has to cover the whole fall of the week.

It also [ran on testnet](RECEIPTS.md#a-real-crash-on-the-day-of-a-dividend), with a loan of 70% and a real fall of 20%.
