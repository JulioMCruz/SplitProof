# SplitProof

![One stock split. Two outcomes.](web/public/cover.jpg)

A price oracle for Stellar that keeps loans backed by tokenized stocks correct through stock splits, reverse splits and reinvested dividends. Blend v2 pools can use it as they are.

**[Try the demo in your browser](https://splitproof-oracle.vercel.app)**. It takes a minute, needs no wallet, and every step is a real testnet transaction. You can also sign the steps yourself with [Varial](https://varialwallet.com), the wallet that used to be called Freighter.

**The problem.** After a 4-for-1 split, one token stands for four shares and each share costs a quarter. The token is worth the same. A lending pool that reads only the share price sees a 75% crash and liquidates healthy loans. Nobody attacked anything and the price is right. After a reverse split it sees the price multiply by ten, and lets a borrower take out far more than the stock is worth.

**What SplitProof does.** It sits between the stock's price feed and the pool. It multiplies the share price by the shares each token stands for, stops giving a price just before a split, and starts again only when the new numbers add up to the value the token had before.

```mermaid
flowchart LR
    issuer(["Stock issuer"]) -->|"announces the split, with a date"| token["Stock token<br>4 shares per token"]
    feed["Price feed<br>$100 a share"]

    token --> sp{{"<b>SplitProof</b><br>4 × $100"}}
    feed --> sp
    sp -->|"$400 a token"| guarded["Pool with SplitProof<br>The loan is healthy"]
    feed -->|"$100, taken for the price of a token"| plain["Pool without SplitProof<br>Liquidates a healthy loan"]

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    classDef bad fill:#0f0f0f,stroke:#0f0f0f,color:#ffffff
    class sp,guarded good
    class plain bad
```

## See it run

```bash
make demo
```

That needs only Node 22.18 or later. It creates throwaway testnet accounts and runs two stories with real transactions, about a minute in all. Each one sets up two real Blend v2 pools with the same settings and the same loan: 10 tokens worth $4,000, $2,000 borrowed. The only difference is the oracle address each pool was given.

| | Without SplitProof, reads the stock feed | With SplitProof |
|---|---|---|
| **4-for-1 split** | Values the stock at $1,000 and puts the healthy loan up for liquidation | Refuses: no price during the change. After reopening, Blend refuses because the loan is healthy, and lends the same borrower $500 more |
| **1-for-10 reverse split** | Values the stock at $40,000 and lends $20,000 more | Refuses: no price during the change. After reopening, Blend refuses because $4,000 does not cover $22,000, and lends an ordinary $500 |

For the same thing with buttons, open [the demo page](https://splitproof-oracle.vercel.app), or run `make web` to serve it yourself.

### Proof on testnet

<!-- proof:start -->
Every link opens the transaction on Stellar Expert.

| Step | 4-for-1 split | 1-for-10 reverse split |
|---|---|---|
| Two pools funded, the same loan in each | [open](https://stellar.expert/explorer/testnet/tx/e7e1c7151ba5ca7f0f824aaba7c774a6bc99fb8a33267cfc08bd4c5ab3ff23b3) | [open](https://stellar.expert/explorer/testnet/tx/686e0373fd9f39dd5900dab526473cf8781a39acff58deb9c431e20dd7b760eb) |
| Issuer announces the split | [announce](https://stellar.expert/explorer/testnet/tx/cb6163857ed08c003a07bfc62a85a369535b20b283711ae1e785862f450cf879) | [announce](https://stellar.expert/explorer/testnet/tx/5f8ce42493c4f566ee781be917fc63c9a1d7259b3e5033c9361bfda3bacb0c92) |
| Feed publishes the new share price | [publish](https://stellar.expert/explorer/testnet/tx/03635855cb638cc0161657af1a965e37be60601c74d639a6c197cea6eb937ecf) | [publish](https://stellar.expert/explorer/testnet/tx/54bbe3f68c4b32c63ac63c9ac384917b13e3be7a0a9a71e48a3195c89e90824d) |
| Liquidate both loans, or borrow $20,000 more from both | [without: done, with: no price](https://stellar.expert/explorer/testnet/tx/6923694dd1aae53fa81a9fddaba7092370810e852546a6f93e6e27222b329dc9) | [without: done, with: no price](https://stellar.expert/explorer/testnet/tx/2b04928b2fd4c21ffcca80d4551aa581dd2274e2abf398ebafed8dfbb48f1f0e) |
| SplitProof checks the numbers | [reopen](https://stellar.expert/explorer/testnet/tx/45673dc742645dc6fdab0d7ae5629afd7167d4a8c73275331a30df295826e369) | [reopen](https://stellar.expert/explorer/testnet/tx/ac998a9901862feecdeeba213e72879cef0950e74a7e0dbf44490a7a58f0096f) |
| Try again | [healthy loan](https://stellar.expert/explorer/testnet/tx/ae2e81a01e3763c82f6028f5c1f0dbce46afc554c87857a26dc03f8506bc1870) | [not enough collateral](https://stellar.expert/explorer/testnet/tx/7ea9296d3f0d93c23895869b80690c22b0c6a30e6d942fe6c002e24080443c3e) |
| Borrow $500 more, an ordinary loan | [with: lends, without: in liquidation](https://stellar.expert/explorer/testnet/tx/995d0b9b9055c8de7353cddb8f02ba13b52915d4b9eb0128037017caf004f2f4) | [both lend](https://stellar.expert/explorer/testnet/tx/7f963179dc02a9681c2719fd2b52c7d880498b16ab5a9f86b14c371a600c06f0) |

What the mistake costs, carried to the end with `cd web && npm run auction` (about 17 minutes): the loan is [put up for liquidation](https://stellar.expert/explorer/testnet/tx/ad1a087448988f4a7f76f1e8950679dc0c76e7cfbf8f37ad4640dcf2fd4f213a), and 200 ledgers later [a bidder pays $1,970 and leaves with $4,000 of stock](https://stellar.expert/explorer/testnet/tx/44e8663ae0c816bc10385a345a8438f23d795990e4eee6efbf40d3e9c1dcf48f). The same loan in the pool with SplitProof is untouched.

Contracts: the demo's [stage](https://stellar.expert/explorer/testnet/contract/CCVUG72IISVFKDXHSJ2IIREARU5EQOQ2BVDICFNPIGKDNGYKT32WNOJR) is `CCVUG72IISVFKDXHSJ2IIREARU5EQOQ2BVDICFNPIGKDNGYKT32WNOJR`. It deploys a new stock, dollar, feed, oracle and two pools for every visitor, from the code hashes in [deployments/testnet.json](deployments/testnet.json). The Blend pool's hash is the one of Blend's own v2 pools on testnet.
<!-- proof:end -->

## How it works

A 4-for-1 split from start to finish:

```mermaid
sequenceDiagram
    actor I as Issuer
    participant T as Stock token
    participant F as Price feed
    participant S as SplitProof
    participant B as Blend pool
    actor A as Anyone

    B->>S: Price of one token?
    S-->>B: $400 (1 share at $400)
    I->>T: Announce a 4-for-1 split, with a date
    A->>S: mark
    Note over F,S: Keeps the old price: $400

    rect rgba(253, 218, 36, 0.22)
        Note over S: Closes just before the split
        B->>S: Price of one token?
        S-->>B: No price
        Note over B: On hold. Paying back still works
        Note over T: The split takes effect by itself.<br>One token is now 4 shares
        Note over F: Publishes $100 a share
        A->>S: reopen
        Note over T,S: 4 shares at $100 = $400.<br>Same value as before, so it opens
    end

    B->>S: Price of one token?
    S-->>B: $400 (4 shares at $100)
```

What each side sees along the way:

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

How it decides whether to open again:

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 40, "rankSpacing": 38}}}%%
flowchart TD
    price["The feed publishes a price from after the split"]
    marked("1. Was the old price marked right before closing?")
    same("2. Is a token worth about what it was before?")
    better("3. Does the new share count fit that price better than the old one?")
    reopen["Anyone can call reopen"]
    closed["Stays closed"]
    guardian["The guardian lists the token again and says what it is worth"]
    served(["Prices are served"])

    price --> marked
    marked -->|yes| same
    same -->|yes| better
    better -->|yes| reopen
    reopen --> served
    marked -->|no| guardian
    same -->|no| closed
    better -->|no| closed
    closed -->|"next price from the feed"| price
    closed -->|"the stock really moved that much"| guardian
    guardian --> served

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    classDef bad fill:#0f0f0f,stroke:#0f0f0f,color:#ffffff
    class reopen,served good
    class closed bad
```

Question 3 is skipped for changes of 2% or less, where both prices are nearly the same.

The same check stops a feed that keeps repeating the old price, an issuer that publishes a wrong share count, and a share count that changes with no announcement. `status` says which one it is.

Blend needs no change because its pools already stop when their oracle has no price. The tests run against Blend's own contract, downloaded from Stellar.

## Use it in a Blend pool

List each token once, then create the pool with SplitProof as its oracle.

```bash
stellar contract invoke --id $SPLITPROOF --source guardian -- list \
  --token $STOCK \
  --feed_asset '{"Other":"ACME"}' \
  --rules '{"close_before":900,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":3600}' \
  --expected '{"multiplier":"1000000000000000000","price":"4000000000"}'
```

`expected` is what the guardian checked outside the network: one share per token, worth $400 in a feed with 7 decimals. Listing fails if the token and the feed are more than 2% away from that. With these rules the oracle closes 15 minutes before a split, and the mark has to be from the last hour before it.

Assets that are not listed go straight to the feed, so one address serves the whole pool. List a token before the pool starts using it.

The token has to answer one call, `share_info`, with plain numbers: shares per token now, the last change and the next one. `contracts/share-token` is a working example. It follows the shape of [an open proposal for Stellar tokens](https://github.com/orgs/stellar/discussions/2073) and counts shares with 18 decimals like [ERC-8056](https://eips.ethereum.org/EIPS/eip-8056).

## How others handle it

Stopping before a split and multiplying by the share count is not new, and it already runs with real money on other networks. What changes is who decides that it is safe to start again.

| | Before the split | Who starts it again |
|---|---|---|
| [Kamino Scope](https://github.com/Kamino-Finance/scope/blob/eff5d61b35f21246c02c263087c57f80238f52e7/programs/scope/src/oracles/chainlink.rs), Solana | Suspends the price 24 hours ahead | An operator approves the new share count |
| [Fluid](https://github.com/Instadapp/fluid-contracts-public/blob/main/contracts/oracleV2/stocks/clxStockOracle/SPEC.md), Ethereum networks | Freezes 24 hours ahead | Its team or governance, after checking the numbers by hand |
| [Chainlink Data Streams](https://docs.chain.link/data-streams/tokenized-asset-streams/handling-stock-splits) | Publishes the new share count and its date | Whoever integrates it, with a checklist |
| **SplitProof**, Stellar | Closes for the time each listing sets | Anyone, once the contract has checked that a token is worth what it was |

A limit on price jumps, or asking several oracles, does not solve it. After a split every source agrees on the new share price, and it is right.

## Why now

- [DTCC plans to bring tokenized assets to Stellar](https://www.coindesk.com/business/2026/05/27/dtcc-plans-to-bring-tokenized-assets-to-stellar-in-latest-wall-street-blockchain-push) in the first half of 2027.
- [Janus Henderson launched a Nasdaq-100 fund on Stellar](https://www.ledgerinsights.com/janus-henderson-launches-native-tokenized-nasdaq-100-fund-on-stellar/) in October 2026.
- In July 2026 a lending app on another network was left with [about $403,000 of bad debt](https://www.coindesk.com/tech/2026/07/01/tokenized-google-stock-inflated-7-700-in-rare-defi-lending-exploit) when a tokenized stock was valued 78 times too high. The share price was right and the conversion between tokens was wrong. It was not a split, but it is the same kind of mistake, and the check in step 3 is there to stop it.

## Limits

- It relies on the issuer announcing the split, with the right date, before the feed changes its price. A split that nobody announces, or one that is called off and happens anyway, is served like any other price move. To fix a wrong ratio, the issuer should use `correct`, which keeps the date, and not `cancel`.
- The check bounds the error, it does not remove it. For changes of 2% or less, such as most reinvested dividends, a repeated old price can pass, and the error is no larger than the change itself.
- A small split can be ambiguous. Say a stock splits 5-for-4, falls 12% while the feed is silent, and the feed then publishes a price that still counts old shares. That price looks right, and the token is served 25% too high. With a limit of 20%, a 3-for-2 split needs a fall of more than 20% for this to happen, and a 4-for-1 split one of 70%.
- A stock that really moves more than `max_move_bps` across a split needs the guardian. After a small split, a smaller move can be enough, because the old and the new price are harder to tell apart.
- The guardian is trusted with the price. The checks in `list` stop its mistakes, not a stolen key: whoever holds it can change the rules until the listing closes, and then list the token at another value. Use an account with several signers.
- The mark needs the time between the announcement and the closing. If the issuer announces later than that, nobody can take one and the guardian has to reopen. Real notices are short: of the 17 splits [xStocks lists](https://api.xstocks.fi/api/v2/public/corporate-actions/history?pageSize=100&page=1) up to December 27, 2026, 10 were registered less than an hour ahead, and the shortest 20 minutes ahead. That is why the example closes 15 minutes before.
- While a listing is closed, nobody can start a liquidation. Keep `close_before` short and have splits take effect while the market is closed.
- A Blend liquidation that was already running keeps running while the listing is closed, and after 400 ledgers its price reaches zero. Bidders can still take it if they fill it and repay in the same call.
- Blend itself refuses prices older than 24 hours, so weekends need a feed that keeps publishing.
- Dividends paid in cash are out of scope.
- No stock issuer on Stellar answers `share_info` yet. The proposal above is still under discussion.
- The code has tests and no external audit. It runs on testnet only.
- `contracts/share-token` shows the calls SplitProof needs. It is not a token to issue: one key can mint without limit and cannot be replaced, and `correct` can change the ratio until the last second, whatever notice was promised.
- In the demo, the stock, the dollar, the price feed and Blend's backstop fund are stand-ins. The two pools run Blend's own v2 contract.

## Tests

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

GitHub runs all of it on every push, and builds the page.

- `contracts/oracle/tests/rules.rs`: when a price is served and when it is not.
- `contracts/oracle/tests/blend.rs`: splits, reverse splits, a full liquidation and a real crash, in Blend's own pool contract.
- `contracts/demo-stage/tests/stage.rs`: the whole demo with the compiled contracts, inside Stellar's limits for one transaction.

## Signing with a wallet

The page signs with a throwaway account unless you choose your own. With a wallet, it refuses to continue if:

- Varial is not on testnet, or signs with another account.
- Stellar's server adds a permission this step does not need, or a fee above 20 test XLM. This is checked before you are asked to sign.
- The transaction that comes back is not the one it asked for.

If Stellar is slow, trying again sends the same signed transaction, so a step never happens twice. The page loads nothing from other sites and only talks to Stellar's testnet.

## What is where

| Folder | What it is |
|---|---|
| `contracts/oracle` | **SplitProof.** The part to reuse |
| `contracts/share-token` | A SEP-41 token with announced splits and reinvested dividends |
| `contracts/demo-feed`, `demo-backstop`, `demo-stage` | Stand-ins and setup for the demo |
| `vendor` | Blend's v2 pool contract as deployed on Stellar, with its MIT license |
| `web` | The page and the terminal demo |
| `scripts/deploy.sh` | Builds everything and deploys the demo to testnet |

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation. "Stellar" is its trademark.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE).
