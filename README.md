# Splitproof

A price oracle for Stellar that keeps loans backed by tokenized stocks correct through stock splits, reverse splits and reinvested dividends. Blend v2 pools can use it as they are.

**The problem.** After a 4-for-1 split, one token stands for four shares and each share costs a quarter. The token is worth the same. A lending pool that reads only the share price sees a 75% crash and liquidates healthy loans. After a reverse split it sees the price multiply by ten, and lets a borrower take out far more than the stock is worth.

**What Splitproof does.** It sits between the stock's price feed and the pool. It multiplies the share price by the shares each token stands for, stops giving a price just before a split, and starts again only when the new numbers add up to the value the token had before.

## See it run

```bash
make demo
```

That needs only Node 22.18 or later. It creates throwaway testnet accounts and runs two stories with real transactions, about a minute in all. Each one sets up two real Blend v2 pools with the same settings and the same loan: 10 tokens worth $4,000, $2,000 borrowed. The only difference is the oracle address each pool was given.

| | Plain pool, reads the stock feed | Guarded pool, reads Splitproof |
|---|---|---|
| **4-for-1 split** | Values the stock at $1,000 and puts the healthy loan up for liquidation | Refuses: no price during the change. After reopening, Blend refuses because the loan is healthy |
| **1-for-10 reverse split** | Values the stock at $40,000 and lends $20,000 more | Refuses: no price during the change. After reopening, Blend refuses because $4,000 does not cover $22,000 |

For the same thing with buttons, run `make web` and open the address it prints.

### Proof on testnet

<!-- proof:start -->
<!-- proof:end -->

## How it works

| When | What `lastprice` answers | What a Blend pool does |
|---|---|---|
| Quiet days | Share price times shares per token | Works as always |
| From `close_before` seconds before an announced split | `None` | Refuses to lend, release collateral or liquidate. Paying back and adding collateral still work |
| After the split, until `reopen` | `None` | Same |
| After `reopen` | New share price times new shares per token | Works as always |

1. The issuer announces the split on the token, with a date. Balances never change. The new share count takes effect by itself at that second.
2. Anyone calls `mark` right before the oracle closes. It records the last share price that belongs to the old share count. A mark older than `max_mark_age` does not count.
3. Once the feed publishes a price from after the split, anyone calls `reopen`. It works only if the token is worth about what it was before (within `max_move_bps`), and only if the new share count explains the new price better than the old one does.
4. If not, the listing stays closed. The way out is the guardian, who lists the token again and has to say how many shares it stands for and what it should be worth.

The same check stops a feed that keeps repeating the old price, an issuer that publishes a wrong share count, and a share count that changes with no announcement. `status` says which one it is.

Blend needs no change because its pools already stop when their oracle has no price. The tests run against Blend's own contract, downloaded from Stellar.

## Use it in a Blend pool

List each token once, then create the pool with Splitproof as its oracle.

```bash
stellar contract invoke --id $SPLITPROOF --source guardian -- list \
  --token $STOCK \
  --feed_asset '{"Other":"ACME"}' \
  --rules '{"close_before":3600,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":7200}' \
  --expected '{"multiplier":"1000000000000000000","price":"4000000000"}'
```

`expected` is what the guardian checked outside the network: one share per token, worth $400 in a feed with 7 decimals. Listing fails if the token and the feed are more than 2% away from that. With these rules the oracle closes one hour before a split, and the mark has to be from the hour before that.

Assets that are not listed go straight to the feed, so one address serves the whole pool. List a token before the pool starts using it.

The token has to answer one call, `share_info`, with plain numbers: shares per token now, the last change and the next one. `contracts/share-token` is a working example. It follows the shape of [an open proposal for Stellar tokens](https://github.com/orgs/stellar/discussions/2073) and counts shares with 18 decimals like [ERC-8056](https://eips.ethereum.org/EIPS/eip-8056).

## Why now

- [DTCC plans to bring tokenized assets to Stellar](https://www.coindesk.com/business/2026/05/27/dtcc-plans-to-bring-tokenized-assets-to-stellar-in-latest-wall-street-blockchain-push) in the first half of 2027.
- [Janus Henderson launched a Nasdaq-100 fund on Stellar](https://www.ledgerinsights.com/janus-henderson-launches-native-tokenized-nasdaq-100-fund-on-stellar/) in October 2026.
- In July 2026 a lending app on another network was left with [about $403,000 of bad debt](https://www.coindesk.com/tech/2026/07/01/tokenized-google-stock-inflated-7-700-in-rare-defi-lending-exploit) when a tokenized stock was valued 78 times too high. The share price was right and the conversion between tokens was wrong. It was not a split, but it is the same kind of mistake, and the check in step 3 is there to stop it.

## Limits

- It relies on the issuer announcing the split, with the right date, before the feed changes its price. A split that nobody announces, or one that is called off and happens anyway, is served like any other price move. To fix a wrong ratio, the issuer should use `correct`, which keeps the date, and not `cancel`.
- The check bounds the error, it does not remove it. For changes of 2% or less, such as most reinvested dividends, a repeated old price can pass, and the error is no larger than the change itself.
- A stock that really moves more than `max_move_bps` across a split needs the guardian. After a small split, a smaller move can be enough, because the old and the new price are harder to tell apart.
- The guardian is trusted. While prices are being served it cannot move them, but it sets the rules, and it has the last word on the value of a token whose listing is closed. Use an account with several signers.
- While a listing is closed, nobody can start a liquidation. Keep `close_before` short and have splits take effect while the market is closed.
- A Blend liquidation that was already running keeps running while the listing is closed, and after 400 ledgers its price reaches zero. Bidders can still take it if they fill it and repay in the same call.
- Blend itself refuses prices older than 24 hours, so weekends need a feed that keeps publishing.
- Dividends paid in cash are out of scope.
- No stock issuer on Stellar answers `share_info` yet. The proposal above is still under discussion.
- The code has tests and no external audit. It runs on testnet only.
- In the demo, the stock, the dollar, the price feed and Blend's backstop fund are stand-ins. The two pools run Blend's own v2 contract.

## Tests

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

- `contracts/oracle/tests/rules.rs`: when a price is served and when it is not.
- `contracts/oracle/tests/blend.rs`: splits, reverse splits, a full liquidation and a real crash, in Blend's own pool contract.
- `contracts/demo-stage/tests/stage.rs`: the whole demo with the compiled contracts, inside Stellar's limits for one transaction.

## What is where

| Folder | What it is |
|---|---|
| `contracts/oracle` | **Splitproof.** The part to reuse |
| `contracts/share-token` | A SEP-41 token with announced splits and reinvested dividends |
| `contracts/demo-feed`, `demo-backstop`, `demo-stage` | Stand-ins and setup for the demo |
| `vendor` | Blend's v2 pool contract as deployed on Stellar, with its MIT license |
| `web` | The page and the terminal demo |
| `scripts/deploy.sh` | Builds everything and deploys the demo to testnet |

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE).
