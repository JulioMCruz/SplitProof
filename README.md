# SplitProof

![One stock split. Two outcomes.](web/public/cover.jpg)

A price oracle for Stellar that keeps loans backed by tokenized stocks correct when a stock splits. A new Blend v2 pool can use it with no change to Blend.

**A split is not a crash.** In the demo, two Blend pools on testnet get the same loan and the same 8 for 1 split. Without SplitProof the pool lends $20,000 too much and is left **$16,807 short** if the borrower does not pay back. With SplitProof it is **$0**, and it lends again as soon as the numbers match. Then IBM really falls 22% overnight, as it did on July 14, 2026. A pool that stops on big jumps is stuck. The one with SplitProof starts the liquidation right away.

## How to run

**[In your browser](https://splitproof-oracle.vercel.app)**, with no wallet and nothing to install. **Run it live** plays the stories on testnet, and **Borrow $100** takes a real loan in the live pool. Or here, with only Node 22.18 or later and no keys:

```bash
make demo             # three stories on testnet, in about a minute
cd web
npm run loan          # a real loan in a live Blend pool, at today's price
npm run split-day     # the real day SanDisk split, read from Robinhood Chain
npm run split-history # every split of these 47 stocks since 1970
npm run market        # what people borrow against these stocks there, right now
```

The first two make their own testnet accounts and print a receipt for every step. `make test` runs 99 contract tests, among them 294 splits and the real trades of that day. It needs Rust and stellar-cli 30.

## The day it really happened

On November 20, 2026, SanDisk split 8 for 1. On Robinhood Chain, where people borrow against these stocks today, the issuer [stopped the token's price by hand](https://robinhoodchain.blockscout.com/tx/0xe9d3cc34db8675163ca980b9d54455fead391e6c51ccb6b05d827b12d0127528). It [started it again by hand](https://robinhoodchain.blockscout.com/tx/0x6133adb5ea1f0abfe6a55089e5d95fa353a0f2cf87a5db2d0cec05188c033d2e) 12 hours and 18 minutes later. Chainlink, which publishes that price, [describes the step](https://docs.chain.link/data-feeds/tokenized-equity-feeds/robinhood): a big change "requires a scheduled pause window and manual confirmation before unpause".

| | That day, by hand | SplitProof, with the same trades |
|---|---|---|
| No price for | 12 h 18 min | 6 h |
| Back after the split | 33 min 50 s | **26 s** |
| Who starts it again | The issuer | Anyone. The contract checks the numbers |

Stopping is right. But somebody has to do it, on every network where the token is used. SplitProof puts that job in a contract, so a pool on Stellar does not wait for anybody. The right column is [a test](contracts/oracle/tests/real_day.rs) that goes through the 150 real trades around the split, with the rules of the live pool.

## Who it is for

**Whoever opens the first Blend pool for stocks on Stellar.** That team has to choose its price oracle well, because a Blend pool can never change it.

- **From Stellar, people can already borrow against them.** Since November 2026, [SODAX's money market](https://docs.sodax.com/money-market) takes 11 of these stocks from Stellar as collateral: AAPL, MSFT, NVDA, TSLA, SPY and six more. The loan itself is made on another network, Sonic. It has just started, with about $1,000 of stock in it on December 28, 2026. A Blend pool would keep both on Stellar.
- **The stocks are here.** [SODAX](https://github.com/gosodax/sodax-sdks) issues 47 stock tokens from Robinhood Chain on Stellar. They are classic assets, so nothing there says how many shares one stands for. SanDisk's stands for 8. Another 16 have grown by up to 2.1% with reinvested dividends.
- **Where they started, it is a real market.** On Robinhood Chain, $877,184 was borrowed [on Morpho](https://morpho.org/blog/the-morpho-effect-october-2026) against these same stocks on December 28, 2026. `npm run market` reads the figure of now.
- **More are coming.** DTCC, which settles most trades in US securities, expects the assets it tokenizes to reach Stellar in the first half of 2027, ["including relevant corporate actions and reporting"](https://www.dtcc.com/press-releases/2026/tokenization-service-to-connect-with-stellar-public-blockchain-as-dtc-advances-multi-chain-strategy). A stock split is a corporate action.

SplitProof is new, and nobody uses it yet. We found no Blend pool that takes these tokens yet either, which is the moment to choose the oracle.

## The problem

A stock token stands for a number of shares. On November 20, 2026, SanDisk split 8 for 1. Two numbers had to change: a share went from $755.16 to $89.91, and a token went from 1 share to 8. They come from different places, so one of them changes first. In between, multiplying the latest price by the latest share count is about eight times too high or too low. People got it wrong too: as the split took effect, [quote pages showed SanDisk down 87%](https://proactiveinvestors.com/companies/news/1102203).

- **The share count changes first.** A token looks like $6,041 instead of $719. A borrower takes out far more than the stock is worth.
- **The price changes first.** A token looks like $90. Healthy loans get liquidated.

Soon after, both numbers are right again. The loan was already made, and the liquidation already started. Nobody attacked anything.

**What SplitProof does.** It sits between the price feed and the pool. It stops giving a price before a split, and starts again only when the new price fits the new share count and does not fit the old one. Anyone can start it again, because the contract does the checking. When the numbers cannot settle it, it waits for its guardian.

```mermaid
flowchart LR
    feed["Price feed<br>$89.91 a share"]
    count["Share count<br>8 shares a token"]

    feed --> sp{{"<b>SplitProof</b><br>Do both describe the same share?"}}
    count --> sp
    sp -->|"yes: $719 a token"| pool["Blend pool<br>Works as always"]
    sp -->|"no, or not sure: no price"| hold["Blend pool<br>Nobody can borrow or liquidate.<br>Paying back still works"]

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    classDef wait fill:#f2f2f2,stroke:#8c8c8c,color:#0f0f0f
    class sp,pool good
    class hold wait
```

## How it compares

`compare.rs` runs 294 splits: 14 ratios from 50-for-1 to 1-for-25, 7 moves of the stock itself from -15% to +15%, and 3 orders of events (the price first, the share count first, and a feed that goes back to the old price once, an hour later). A result is wrong if a pool was ever told a value more than 5% off. Then the stock crashes 5 times, from -25% to -60%, with no split around.

| How the token is priced | Wrong | Needs a person | Crashes it holds back |
|---|---|---|---|
| Latest price × latest share count | 288 of 294 | 0 | 0 |
| Close the day before, open at the next price | 190 | 0 | 0 |
| The same, and a person approves | 0, if they are never wrong | 294 | 0 |
| Pause when the value jumps more than 10% | 11 | 85 | 5 of 5 |
| Pause when the value jumps more than 20% | 22 | 7 | 5 of 5 |
| Pause when the value jumps more than 30% | 43 | 9 | 3 of 5 |
| **SplitProof** | **0** | **36**, all 4-for-3, 5-for-4 or 11-for-10 | **0 of 5** |

A pause on big jumps is the closest rival, and with a 20% limit it is right about big splits like SanDisk's. But it cannot tell a split from a crash, which is when a pool most needs to liquidate, and it lets small splits through. No limit fixes both: a tighter one stops more often, and a looser one gives more wrong prices.

Crashes are not the rare case. In the year to December 24, 2026, the 47 stocks on Stellar had **one split**. Eight times, one of them [opened 20% or more below its last close](docs/DESIGN.md#eight-crashes-one-split).

SplitProof only doubts the price around a split. In exchange, it needs its guardian when a split is too small to tell from a move of the stock. **That is rare in real life.** Yahoo Finance knows of [85 splits and stock dividends](contracts/oracle/tests/data/splits.txt) of these 47 stocks since 1970. With the move that each stock really made that night, [the contract](contracts/oracle/tests/real_splits.rs) gives no wrong price, and in 76 of them anyone can reopen it. The other 9 gave 1.28 shares or less for each one, and 8 of those were before 2007. [On testnet](#live-on-testnet), the guardian has done its part too.

Closing before a split is not new. [Kamino and Fluid](docs/DESIGN.md#who-else-does-this) do it on other networks, and there an operator, a team or a vote decides when to start again. In SplitProof the contract checks the numbers, so anyone can.

## Live on testnet

| | |
|---|---|
| [A Blend v2 pool](https://stellar.expert/explorer/testnet/contract/CAJOBE4VPAX3XQRM43HT7M2C4DBVIQZI56JUNGJ2KS4OOP6MWIAK46SM) that stays open | [SplitProof](https://stellar.expert/explorer/testnet/contract/CANE5XGFERPAGQMTVBN3URNQ7ZZYUT5DZL7JPUXGURG7PSNMYP6AVWVI) is its only oracle. It lends Circle's test dollars on test SNDK, and `npm run loan` takes a loan there from a new account: [borrowed](https://stellar.expert/explorer/testnet/tx/8a790adef404b62b6ebe1ae6d3f8966dd4a2c8157aac73c6ca8fe59d390864a8), [paid back](https://stellar.expert/explorer/testnet/tx/434328a40d1a72f31085729b94e8241b4b9431ca44f7171e39f4007d5cee94dd) |
| Prices of today for 40 stocks | Bought with x402 in USDC on Stellar, and [checked by signature](https://stellar.expert/explorer/testnet/contract/CCYGXVRMPKPITHHDLE3HS3XEKJJPCZZNVWC7ZO5AJL3NM2BMWNP2VXLF) in the feed. The dollar comes from [Reflector](https://reflector.network), through [a router](https://stellar.expert/explorer/testnet/contract/CAXS4L4FRMPLDRX5QYICVQ6XKGF5EABN777GBD6466LPTKBBZ5YEVOSU) |
| [The share counts](https://stellar.expert/explorer/testnet/contract/CDT466Q73HRRFGPVLLAQM6B5LEQ5VJZ4ZBTOGL2B4SYH67JTG3C54OTX) of all 47 stock tokens on Stellar | Copied from Robinhood Chain. `npm run stocks` compares both, without a key |
| [A job](.github/workflows/live.yml) on GitHub, set for every hour | Brings prices and counts, records the last price before a split, and reopens after it. [Rehearsed](scripts/rehearse.sh) with a split four minutes ahead: [recorded](https://stellar.expert/explorer/testnet/tx/596c276faf51537668d719d6ecb14f19094f09f52e08441472886e68348e0666), [reopened](https://stellar.expert/explorer/testnet/tx/f05a94acf990168706f59daaf78fa2f38493c732b8a1651e1275bc57860b1b07) |
| Two splits that need the guardian | [5 for 4](scripts/small-split.sh), where the new price fits both share counts: [paid back while closed](https://stellar.expert/explorer/testnet/tx/ca0d8c62783dc11de043a9eb0e273c88e00a1746c65d0d8cb4a0c43e8282ac1d), [the guardian spoke](https://stellar.expert/explorer/testnet/tx/845f36023091bcbaf95a1b382d8343368130d0bad75e3b3df3d4f8f6b2474aa2), [lent again](https://stellar.expert/explorer/testnet/tx/a470b7de272752c0eb4c3dd7e6af182dec3e7e075335ff0db94f87eb04c86d2a). [8 for 1, without notice](scripts/surprise-split.sh): [paid back while closed](https://stellar.expert/explorer/testnet/tx/c1eabd9f9681a37a8e4f9eb6ef374a5e0ca0a8c8b2336a39e75840d859a9f756), [the guardian spoke](https://stellar.expert/explorer/testnet/tx/928c3661f4c28a3daf0e55ed536df641563b1e4b14e001641b80fb4ca61c20d9), [lent again](https://stellar.expert/explorer/testnet/tx/95e278e6f802e7eb8362edf61c7a1b1119a424444f94357dabcf3df13b7c6c1a) |

The test SNDK stands for the real token, which is on Stellar's main network and stands for the same 8 shares.

```text
1 SNDK token = 8 shares x $86.52 = $692.14
The pool lends up to $460.27 on it.
Priced as a single share, it would be $57.53.

Borrowed $100.00
Asked for $362.00 more, just past the limit: refused.
Paid back, stock returned
```

## The three stories

Each one sets up two real Blend v2 pools with the same settings and the same loan, at real prices. The only difference is the oracle address each pool was given.

**When the stock splits**, both pools have lent $4,000 against 10 tokens worth $7,552. The pool without SplitProof does count the shares. It multiplies the latest price by the latest share count, from the same feed and the same registry that SplitProof reads.

| | Without SplitProof | With SplitProof |
|---|---|---|
| **The share count changes first** | Values the stock at $60,413 and lends $20,000 more. It ends up owed $24,000 against $7,193 of stock: **$16,807 short** if the borrower does not pay back | No price in between. Then it reopens, refuses the $20,000, and lends an ordinary $500: **$0 short** |
| **The price changes first** | Values the stock at $899 and starts selling a healthy loan's collateral. The borrower can lose up to **$3,193**: $7,193 of stock for a $4,000 loan | No price in between. Then it reopens, the loan is healthy, and the borrower gets $500 more: **$0** at risk |

A [test](contracts/oracle/tests/blend.rs) carries the liquidation to the end: a bidder pays the $4,000 loan and leaves with $7,193 of stock.

**When the stock really crashes**, both pools have lent $1,900 against 10 IBM tokens worth $2,902, and the other pool has a price guard: it gives no price while the value is more than 20% away from the last one it gave.

| | With a price guard | With SplitProof |
|---|---|---|
| **IBM opens at $226.37, down from $290.23** | No price. The pool cannot liquidate | Passes the price on. The liquidation starts with $2,264 of stock behind the loan |
| **It falls to $205.77** | Still no price: **$1,900 stuck** until the price is back or a person steps in | Still running: **$0** stuck |

IBM's real price was not back within 20% of $290.23 until August 4, three weeks later.

<details>
<summary>Every step of the recorded run, on testnet</summary>

| Step | The price changes first | The share count changes first |
|---|---|---|
| Two pools funded, the same loan in each | [open](https://stellar.expert/explorer/testnet/tx/275d2c9a43e47b44a7824e0193e89532a49ac3d6ca10fc8d2ffbd1c5aac41497) | [open](https://stellar.expert/explorer/testnet/tx/9a38cdf904b1c2ae07d5a1271c794434f3e83040f6b9ff410548d142a6a6f53d) |
| Split announced, old price recorded | [announce](https://stellar.expert/explorer/testnet/tx/9b203eeab8d2d8f9cd89ad58867794d92fe1775a4d06a1bf5d3927e55875a8af) | [announce](https://stellar.expert/explorer/testnet/tx/fa6c016b835174b03af2044fad453851218b3eeabd87d2b6684fbe42d1b7b2eb) |
| The first number changes | [price: $89.91](https://stellar.expert/explorer/testnet/tx/c428a2967e28e6213297b99330bb40561ab090797c7d7ea585a23aa8216ba8e0) | [share count: 8](https://stellar.expert/explorer/testnet/tx/70671c88ed6b08116dff555cbaf852a14382c41b5020766ea49d3b9c0540a70f) |
| Someone goes after both pools | [without: liquidation starts, with: no price](https://stellar.expert/explorer/testnet/tx/1975d04fbf046535aa2141194415f3515c31d350648efefaeed56cdb9fbdbecc) | [without: lends $20,000, with: no price](https://stellar.expert/explorer/testnet/tx/539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322) |
| The other number follows | [share count: 8](https://stellar.expert/explorer/testnet/tx/70ebb0b59f0e3d4437d02dfb134cffc8a5c6c92bd1582a2eab5cc4d1eb117fb8) | [price: $89.91](https://stellar.expert/explorer/testnet/tx/c2d1da323344a8ab06babb19d28aecc6dca7342859d2d5ee66117d3fd9a394bc) |
| SplitProof checks the sum | [reopen](https://stellar.expert/explorer/testnet/tx/3e901040e836bc2c0b68132bb5aafaca8cba5ab836b4bcfe2bcc6e95c5da0901) | [reopen](https://stellar.expert/explorer/testnet/tx/04534ac55bdd663fa128da42e8e7f252674efdfee6c1a5ad96489be6a1049deb) |
| The same attempt again | [with: healthy loan](https://stellar.expert/explorer/testnet/tx/6e5ebc638166d7e855842b00b65fc63676f812f3087fa3403f5d5c1ebc84304b) | [both: not enough collateral](https://stellar.expert/explorer/testnet/tx/54c470299cfd51021f5960b1d0e76afc0dfb21d58884061c7ffe2e6dc56c927b) |
| Borrow $500 more, an ordinary loan | [with: lends, without: in liquidation](https://stellar.expert/explorer/testnet/tx/f515e050943041aa92a01ad30adc68e7f3f85e413681c6b1620a4b5638adf777) | [with: lends, without: not enough collateral](https://stellar.expert/explorer/testnet/tx/112bb72b0363d33b5c24f5fe01bbe94b9747113043026aa69c530f598747aa1c) |

A real crash: [pools funded](https://stellar.expert/explorer/testnet/tx/9eb9983ae09839761247f237b1a66623751d51b1f9ba01adbde2af95a003d14d), [IBM opens 22% lower](https://stellar.expert/explorer/testnet/tx/eec42a7b9e7c8102c1378be4adde4acaea0841dfa203506128a726f1847d4409), [someone tries to liquidate both](https://stellar.expert/explorer/testnet/tx/a3c61a1e3aa64216f5a7a0bfa3c028378e28a12ab609b6ca3b9f488409316d3a), [the price falls further](https://stellar.expert/explorer/testnet/tx/18fd80d09daa6f62ca76ef1ef9170d548a9e710269c5cd9a4eb2f3e98fbfe360), [they try again](https://stellar.expert/explorer/testnet/tx/a8e6ccaffe70b19e742275c7ebb3ef18d15afc8a7fce5d1eb2c9cb288ca86f4a).

The demo's [stage](https://stellar.expert/explorer/testnet/contract/CC4LUKCSXEGM3U3NWO5NYOAFKL4OYJL2PWN3RG5S2DZAT5E4QVYU6PGN) deploys a new dollar, feed, registry, oracles and pools for every visitor, from the code hashes in [deployments/testnet.json](deployments/testnet.json). The Blend pool's hash is the one of Blend's own v2 pools on testnet.

</details>

## How it works

```mermaid
sequenceDiagram
    actor R as Reporters
    participant C as Share registry
    participant F as Price feed
    participant S as SplitProof
    participant B as Blend pool
    actor A as Anyone

    B->>S: Price of one token?
    S-->>B: $755 (1 share at $755.16)
    R->>C: From 14:30, a token is 8 shares
    A->>S: mark
    Note over F,S: Keeps the old price: $755.16

    rect rgba(253, 218, 36, 0.22)
        Note over S: Closes before the split
        B->>S: Price of one token?
        S-->>B: No price
        Note over C: 14:30. The new count takes effect by itself
        Note over F: Publishes $89.91 a share
        A->>S: reopen
        Note over C,S: 8 × $89.91 = $719. Close to $755, so it fits.<br>1 × $89.91 = $90. The old count does not
    end

    B->>S: Price of one token?
    S-->>B: $719 (8 shares at $89.91)
```

[Step by step](docs/DESIGN.md#step-by-step), with every rule. The promise, checked in the tests for every ratio above and others: **as long as the stock itself moves less than `max_move_bps`, the contract by itself never prices a marked split with the wrong share count.** Not before the split, not when it reopens, and not for `watch_for` after that. When a price fits both counts, it says `Ambiguous` and gives no price. If that lasts after the split, its guardian lists the token again, and has to state its share count and its value. A single change of 2% or less, such as a reinvested dividend, needs no mark.

While there is no price, a Blend pool refuses to lend, release collateral or start a liquidation. Paying back and adding collateral still work.

## Where the numbers come from

**The share count** comes from the token itself, if it answers `share_info`, or from a registry, for classic assets, which cannot answer anything. `contracts/share-registry` has a fixed set of reporters, and a change counts once enough of them say the same. They read the three numbers every [ERC-8056](https://eips.ethereum.org/EIPS/eip-8056) token publishes: the count now, the next one and its date.

**The price** can come from any SEP-40 feed that quotes one share.

```mermaid
flowchart LR
    pools["Uniswap pools<br>on Robinhood Chain"] --> pf["PerkOS PriceFeed<br>signs one share: $84.00"]
    pf -->|"paid with x402<br>in USDC on Stellar"| any["Anyone"]
    any -->|post| feed["signed-feed<br>checks the signature"]
    feed --> sp{{"<b>SplitProof</b><br>8 shares × $84.00"}}
    reg["Share registry"] --> sp
    sp --> value["$672 a token"]

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    class sp good
```

`contracts/signed-feed` accepts a price from anyone, because it checks who signed it. `npm run prices` makes a throwaway account, buys every price with test USDC, posts them, and asks SplitProof what each token is worth:

```text
           One share      x shares    SplitProof     Robinhood
AAPL         $343.66       1.00109       $344.03       $344.23
COST        $1055.16      1.020942      $1077.26      $1078.09
SNDK          $86.52             8       $692.14       $687.36

SplitProof gives a price for 40 of 40.
Half of them are within 0.11% of Robinhood's own quote.
```

| | [PerkOS PriceFeed](https://pricefeed.perkos.xyz) | [Pyth Pro](https://app.pyth.com/products?audience=business) |
|---|---|---|
| Source | Uniswap pools on Robinhood Chain | Exchanges, banks and trading firms |
| Stocks on Stellar | 40 of 47, on December 28, 2026. It gives none while a market is too thin | 46 of 47 |
| To use it in a product | $0.001 a price, no account | From $2,500 a month, on the same day |
| In SplitProof | Live on testnet | Not connected yet |

For a pool with real money, a feed with many independent sources is the better choice. PriceFeed is an outside service with its own code, it has the same author as SplitProof, and its publisher is a single key.

## Use it in a Blend pool

Put SplitProof in front of a feed, list each stock once, then create the pool with SplitProof as its oracle. A Blend pool cannot change its oracle later, so this is for new pools. This works on testnet as it is, after `make demo`, with a funded identity called `guardian`:

```bash
stellar contract deploy --wasm-hash d9b0acf474e62d81d085a395d250b9dd0a355cc5b438af68254aa6ddbb9e98f6 \
  --source guardian --network testnet --alias splitproof \
  -- --guardian guardian --feed CAXS4L4FRMPLDRX5QYICVQ6XKGF5EABN777GBD6466LPTKBBZ5YEVOSU

stellar contract invoke --id splitproof --source guardian --network testnet -- list \
  --token CDWLPP3U5QTAQ3YECFN7TY64N6V2WAZZYFMXSJIGCKHTJ7KYC6XK5EEM \
  --feed_asset '{"Other":"SNDK"}' \
  --source '{"Registry":"CDT466Q73HRRFGPVLLAQM6B5LEQ5VJZ4ZBTOGL2B4SYH67JTG3C54OTX"}' \
  --rules '{"close_before":21600,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":86400,"max_count_age":21600,"watch_for":259200}' \
  --expected "$(npm run -s --prefix web prices -- --listings | awk '/^SNDK/ { value = $5 } END { print value }')"
```

`expected` is what the guardian checked outside the network: 8 shares per token, and what a token is worth today. The contract refuses it when it is more than 2% away. Assets that are not listed go straight to the feed, so one address serves the whole pool. If testnet is busy, `export STELLAR_INCLUSION_FEE=1000000` helps. `ORACLE=splitproof SOURCE=guardian ./scripts/pool.sh` then opens a Blend pool on it, with 1,000 test dollars to lend. [docs/DESIGN.md](docs/DESIGN.md#choosing-the-rules) explains each rule.

## Limits

- **It trusts its sources.** SplitProof does not notice a wrong price when there is no split around, and the reporters are trusted together. The registry on testnet has one, and PriceFeed one key, so use them to look, not to lend.
- **It trusts its guardian** with the price. Use an account with several signers.
- **Some splits need the guardian:** those whose size is close to the limit, such as a 4 for 3 with a 20% limit, those announced too late or never, and a stock that really moves more than the limit across its split.
- **While it is closed, nobody can start a liquidation.** One that was already running keeps running.
- It runs on testnet, with tests and no external audit.

[docs/DESIGN.md](docs/DESIGN.md#limits) has the whole list.

## Tests

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

GitHub runs all of it on every push, tests the page with `npm test` and builds it. `contracts/oracle/tests` has the rules, the comparison above, and both split stories with a whole liquidation in Blend's own pool contract.

| Folder | What it is |
|---|---|
| `contracts/oracle` | **SplitProof.** The part to reuse |
| `contracts/share-registry` | Share counts for classic assets |
| `contracts/signed-feed` | A price feed that anyone can update with signed prices |
| `contracts/feed-router` | Several feeds behind one address, for a whole pool |
| `contracts/share-token` | A SEP-41 token that keeps its own share count |
| `contracts/demo-*` | Stand-ins and setup for the demo |
| `vendor` | Blend's v2 pool contract as deployed on Stellar, with its MIT license |
| `web` | The page, and the commands above |
| `scripts` | Deploy everything to testnet, open the live pool, and rehearse a split |

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation, SanDisk, IBM, Robinhood, SODAX, Blend, Reflector, Pyth or DTCC. "Stellar" is a trademark of the Stellar Development Foundation.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE).
