# SplitProof

![One stock split. Two outcomes.](web/public/cover.jpg)

A price oracle for Stellar that keeps loans backed by tokenized stocks correct when a stock splits. A new Blend v2 pool can use it with no change to Blend.

In the demo, two pools on testnet get the same loan and the same 8 for 1 split. **Without SplitProof the pool ends up $16,807 short. With SplitProof it loses nothing**, and lends again as soon as the numbers match.

Pausing on every big jump is not the answer, because a big jump can be real. In the demo's third story IBM falls 22% overnight, as it did on July 14, 2026. A pool with a 20% price guard freezes, and a pool with SplitProof starts the liquidation right away.

**[Try the demo in your browser](https://splitproof-oracle.vercel.app)**. It opens on a run recorded on testnet. **Run it live** makes your own, in about a minute, with no wallet needed.

**The problem.** A stock token stands for a number of shares. On November 20, 2026, SanDisk split 8 for 1. Two numbers had to change: a share went from $755.16 to $89.91, and a token went from 1 share to 8. They come from different places, and one of them always changes first. In between, multiplying the latest price by the latest share count is about eight times too high or too low. People got it wrong too: as the split took effect, [quote pages showed SanDisk down 87%](https://proactiveinvestors.com/companies/news/1102203).

- **The share count changes first.** A token looks like $6,041 instead of $719. A borrower takes out far more than the stock is worth.
- **The price changes first.** A token looks like $90. Healthy loans get liquidated.

Soon after, both numbers are right again. The money is not back: the loan was already made, and the liquidation already started. Nobody attacked anything, and each number was right when it was published. The demo uses real prices, and the loans in it are made up.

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

**Why Stellar, and why now.** DTCC, which settles most trades in US securities, expects the assets it tokenizes to reach Stellar in the first half of 2027, ["including relevant corporate actions and reporting"](https://www.dtcc.com/press-releases/2026/tokenization-service-to-connect-with-stellar-public-blockchain-as-dtc-advances-multi-chain-strategy). A stock split is a corporate action. And the first stocks are already here: [SODAX](https://github.com/gosodax/sodax-sdks) issues 47 stock tokens from Robinhood Chain on Stellar, and [its own money market](https://docs.sodax.com/money-market/index), which runs on Sonic, takes 11 of them as collateral, SanDisk not included, from any network it supports. Read on December 28, 2026, 17 of the 47 no longer stand for one share: SanDisk stands for 8, and the other 16 are up to 2.1% off. On Stellar they are classic assets, so nothing there says it.

`cd web && npm run stocks` checks all 47 for you. It compares the registry in this project with Robinhood Chain, and then multiplies each count by the live price of one share. For all 47, that is what Robinhood's public API quotes for one token:

```text
      Robinhood Chain         Registry        One share       x registry        One token
AAPL          1.00109          1.00109          $346.82          $347.20          $347.20
SNDK                8                8           $84.59          $676.72          $676.72
UPS          1.012382         1.012382          $115.39          $116.82          $116.82
```

## How to run

```bash
make demo
```

That needs only Node 22.18 or later. It creates throwaway testnet accounts and plays three stories with real prices, two of SanDisk's split and one of IBM's fall, in about a minute. Each one sets up two real Blend v2 pools with the same settings and the same loan. The only difference is the oracle address each pool was given.

**When the stock splits**, both pools have lent $4,000 against 10 tokens worth $7,552. The pool without SplitProof does count the shares. It multiplies the latest price by the latest share count, from the same feed and the same registry that SplitProof reads.

| | Without SplitProof | With SplitProof |
|---|---|---|
| **The share count changes first** | Values the stock at $60,413 and lends $20,000 more. It ends up owed $24,000 against $7,193 of stock | No price in between. Then it reopens, refuses the $20,000, and lends an ordinary $500 |
| What that costs | **$16,807**, lost by the pool if the borrower walks away | **$0** |
| **The price changes first** | Values the stock at $899 and starts selling a healthy loan's collateral | No price in between. Then it reopens, the loan is healthy, and the borrower gets $500 more |
| What that costs | Up to **$3,193**, lost by the borrower: $7,193 of stock goes for a $4,000 loan | **$0** |

Both pools have the right price at the end. Only one of them acted on the wrong one, and a right price does not undo that. A [test](contracts/oracle/tests/blend.rs) carries the liquidation to the end: a bidder pays the $4,000 loan and leaves with $7,193 of stock.

**When the stock really crashes**, both pools have lent $1,900 against 10 IBM tokens worth $2,902, and the other pool has a price guard: it gives no price while the value is more than 20% away from the last one it gave.

| | With a price guard | With SplitProof |
|---|---|---|
| **IBM opens at $226.37, down from $290.23** | No price. The pool cannot liquidate | Passes the price on. The liquidation starts with $2,264 of stock behind the loan |
| **It falls to $205.77** | Still no price | Still running |
| What that leaves | **$1,900** that the pool cannot recover by selling the stock, until the price is back or a person steps in | **$0** stuck |

IBM's real price was not back within 20% of $290.23 until August 4, three weeks later.

For the same thing with buttons, open [the demo page](https://splitproof-oracle.vercel.app), or run `make web`.

### Proof on testnet

| Step | The price changes first | The share count changes first |
|---|---|---|
| Two pools funded, the same loan in each | [open](https://stellar.expert/explorer/testnet/tx/adb66587e0dcb7f1fd33672dfa63ea60fb875fdeda1f0742ae076c86876ab944) | [open](https://stellar.expert/explorer/testnet/tx/3284d271f5d4bfb27f57a615e65fbd1d3397861ef45ab2a49f7df382d06c605b) |
| Split announced, old price recorded | [announce](https://stellar.expert/explorer/testnet/tx/978ac2f7fe2e7cd22aa7241056d14d621c8fe9fd73a58e7fbda2d1ccd0797f61) | [announce](https://stellar.expert/explorer/testnet/tx/c5e431932a1a64d92ba43f99de10ffe03b13c15f06d2cfa5058e4294f62abfba) |
| The first number changes | [price: $89.91](https://stellar.expert/explorer/testnet/tx/084333e8a20d9424f9690103625e8032d3a67a958b0aa8b66cec458dd039cdaf) | [share count: 8](https://stellar.expert/explorer/testnet/tx/c3ce627188d4f3949367bd8f1cea60be8ce8903af984be7bb3bb7855990dd734) |
| Someone goes after both pools | [without: liquidation starts, with: no price](https://stellar.expert/explorer/testnet/tx/dd4215a7a58a8f5e2a940775333bec219d70cb3a4ed460df0fc8083ff3629eb6) | [without: lends $20,000, with: no price](https://stellar.expert/explorer/testnet/tx/01b45f3c8a7f9bd03c313e759dd008d24de01e3f73ba4e5c5e91757e9a4dcb10) |
| The other number follows | [share count: 8](https://stellar.expert/explorer/testnet/tx/ad3d8bd8f6f3f7dc5d5ba8248c6627676b85f6a33564f0c4426e8e27938dd1e7) | [price: $89.91](https://stellar.expert/explorer/testnet/tx/a18c214e7dc62fc4b9cb76e709eb60e744e37ef8fd898a6933bf04695d6adfb9) |
| SplitProof checks the sum | [reopen](https://stellar.expert/explorer/testnet/tx/9a9e1c1ed78e4329bc240415c34cd6d073cace1fcc7b1f47fd8e235dd56f7869) | [reopen](https://stellar.expert/explorer/testnet/tx/74ce56a3fea1effcd3029541e68462cb31e1b9eda84768587ac24c4ce5d64333) |
| The same attempt again | [with: healthy loan](https://stellar.expert/explorer/testnet/tx/2886698ac1657c7405e7d713db393845fee6276423e859456facd34db774aa64) | [both: not enough collateral](https://stellar.expert/explorer/testnet/tx/2e2839b03808df6033e9878ff2c1982460cbe22ef1f846c0fa450ceabaaf34fd) |
| Borrow $500 more, an ordinary loan | [with: lends, without: in liquidation](https://stellar.expert/explorer/testnet/tx/5a147b158b9718e60dab6005710c7927e6f44f86c9f19df5485fc4203186b03d) | [with: lends, without: not enough collateral](https://stellar.expert/explorer/testnet/tx/96972fa94a63797483b1091ce72d72eecc1457f5b4fc5f206484fcc70daef1d9) |

A real crash: [pools funded](https://stellar.expert/explorer/testnet/tx/8c4b0f80be60813ba214814a3ac5b6d14970d338f7acacaccec44eb4fe0deeeb), [IBM opens 22% lower](https://stellar.expert/explorer/testnet/tx/016095fbab2207035aef4186db368e76d307053ff73a3a6b901cd7266280cab3), [someone tries to liquidate both](https://stellar.expert/explorer/testnet/tx/b3f110fb23f82b2bc7e6c5faf106a1439d4930cc84c395ce07926755c790b269), [the price falls further](https://stellar.expert/explorer/testnet/tx/04d0ce94c57b61728e7a04b50011d601b62c3dd752f002a1c8649f9a5962f8d5), [they try again](https://stellar.expert/explorer/testnet/tx/3c08ece1d75b2b50e5c0429fdfc39f9b931b9cf2f6a075a2fb0471cc30347d4a).

And the real count: [this transaction](https://stellar.expert/explorer/testnet/tx/f50b9a38d9768e4a068c355759324f32c8b92c64addec6d35bc01bf631f9e39d) lists the SanDisk token that is on Stellar, `CDXNTHFMGQM33UGQBSLZI3BV5UWW62QGZLCEKOXJKMFN2W3KQZKE3LTQ`, in a SplitProof on testnet. The token lives on the main network, and testnet only uses its address as a name. It cannot say how many shares it stands for. The registry can, and at SanDisk's first price after the split a token comes out at 8 × $89.91 = $719.28.

The demo's [stage](https://stellar.expert/explorer/testnet/contract/CA2MH36UOEJ54344UNF6G6BMYTWYH55M7KTXSDOW3JFEMGMM64R4UL26) deploys a new dollar, feed, registry, oracles and pools for every visitor, from the code hashes in [deployments/testnet.json](deployments/testnet.json). The Blend pool's hash is the one of Blend's own v2 pools on testnet.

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

Crashes are not the rare case. In the year to December 24, 2026, the 47 stocks on Stellar had **one split**. Eight times, one of them **opened 20% or more below its last close**, in daily prices from Yahoo Finance: HIMS on February 9 (-22.5%), RBLX on May 1 (-23.3%) and July 31 (-20.1%), AMC on June 23 (-23.6%), IBM on July 14 (-22.0%), INTC (-25.8%) and RDDT (-22.6%) on October 30, and WYFI on December 24 (-22.8%).

SplitProof only doubts the price around an announced split. The price for that is more waiting for the guardian when a split is small. The time each one spends without a price is not counted here.

Closing before a split and multiplying by the share count is not new, and it already runs with real money on other networks. What changes is who decides that it is safe to start again.

| | Before the split | Who starts it again |
|---|---|---|
| [Kamino Scope](https://github.com/Kamino-Finance/scope/blob/eff5d61b35f21246c02c263087c57f80238f52e7/programs/scope/src/oracles/chainlink.rs), Solana | Suspends the price 24 hours ahead | An operator approves the new share count. Small changes can pass by themselves |
| [Fluid](https://github.com/Instadapp/fluid-contracts-public/blob/main/contracts/oracleV2/stocks/clxStockOracle/SPEC.md), Ethereum networks | Freezes 24 hours ahead | Its team or governance, after checking the numbers. It also blocks jumps in price beyond -42% or +68% |
| [Chainlink Data Streams](https://docs.chain.link/data-streams/tokenized-asset-streams/handling-stock-splits) | Publishes the new share count and its date | Whoever integrates it, with a checklist |
| **SplitProof**, Stellar | Closes for the time each listing sets | Anyone, once the contract has checked the numbers. Its guardian, when they fit both counts |

On Robinhood Chain itself, Chainlink's feeds [already include the share count](https://docs.robinhood.com/chain/stock-token-apis/). SplitProof is for a feed that quotes one share, which is how stock prices are published almost everywhere else. [Where the price comes from](#where-the-price-comes-from) has two of them.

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

1. Someone announces the split, with a date: the token itself, or the registry that keeps its share count.
2. Anyone calls `mark`, which records the last share price that belongs to the old count. What counts is when the feed published it, so marking an old price late does not make it recent.
3. The oracle closes `close_before` seconds ahead. If the feed seems to quote new shares even earlier, and there is a mark to tell, it closes right then.
4. Once the feed publishes a price from after the split, anyone calls `reopen`. It works only if a token is worth what it was with the new share count (within `max_move_bps`) and is not with the old one.
5. For `watch_for` seconds after that, a price that fits the old count again is refused.

The promise, checked in the tests for every ratio above and others: **as long as the stock itself moves less than `max_move_bps`, the contract by itself never prices a marked split with the wrong share count.** Not before the split, not when it reopens, and not for `watch_for` after that. When a price fits both counts, nobody can tell from the numbers. The oracle says `Ambiguous` and gives no price. If that lasts after the split, its guardian lists the token again, and has to state its share count and its value. Changes of 2% or less are let through.

`status` answers why there is no price: `Closing`, `WaitingForPrice`, `NoMark`, `ValueMoved`, `Ambiguous`, `NewPrice`, `OldPrice`, `StaleCount`, `NoCount`, `Unannounced` or `NoPrice`. While there is none, a Blend pool refuses to lend, release collateral or start a liquidation. Paying back and adding collateral still work.

## Where the share count comes from

- **The token itself**, if it answers `share_info`. `contracts/share-token` is a working example, in the shape of [an open proposal for Stellar tokens](https://github.com/orgs/stellar/discussions/2073).
- **A registry**, for classic assets, which cannot answer anything. `contracts/share-registry` has a fixed set of reporters and a threshold. A change counts once enough of them say the same, with the token it was read from. They read the three numbers every [ERC-8056](https://eips.ethereum.org/EIPS/eip-8056) token publishes: the count now, the next one and its date.

A [registry on testnet](https://stellar.expert/explorer/testnet/contract/CDT466Q73HRRFGPVLLAQM6B5LEQ5VJZ4ZBTOGL2B4SYH67JTG3C54OTX) holds the real counts of the 47 stocks. `npm run stocks` reads them there and on Robinhood Chain and compares them, without a key. `npm run report` is what its reporter runs.

## Where the price comes from

The three stories replay prices of the past. Real prices of today reach SplitProof on testnet too:

```bash
cd web && npm run prices
```

It needs no key. It makes a throwaway account, buys a signed price for each stock and pays with test USDC, posts them to a feed on Stellar, and asks SplitProof what a whole token is worth. On December 28, 2026 it answered for 41 of 41, and half of the answers were within 0.08% of Robinhood's own quote:

```text
           One share      x shares    SplitProof     Robinhood
AAPL         $347.06       1.00109       $347.44       $347.47
COST        $1059.02      1.020942      $1081.19      $1083.37
SNDK          $84.00             8       $671.99       $670.56
```

[The payment](https://stellar.expert/explorer/testnet/tx/2d4466b6689c506cfd75b0bed0f0a0ac860fdaa2fa703d15765a7e881a49a382), [the 41 prices](https://stellar.expert/explorer/testnet/tx/235a810453b8c9baac92d9b9225011a29daa271ab041da630a55de1ee70bc763), [the feed](https://stellar.expert/explorer/testnet/contract/CAVFUSK4N7Q6LBVT6ZQBQ56ZEHK5NSLOX52UDYC5HAHALX75SESYFM4S) and [the oracle](https://stellar.expert/explorer/testnet/contract/CCWQ6OKEPKZJAVYYSRVM7ZRUDZ5BVPT55RWRW7LLNH2UIX6THH2O4YKG).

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

`contracts/signed-feed` accepts a price from anyone, because it checks who signed it. So whoever needs a fresh price can pay for it and bring it, and nobody has to be trusted to deliver it. On testnet, [a scheduled job](.github/workflows/live.yml) does it every six hours, and copies the share counts again.

SplitProof takes any feed that quotes one share. These two do:

| | [PerkOS PriceFeed](https://pricefeed.perkos.xyz) | [Pyth Pro](https://app.pyth.com/products?audience=business) |
|---|---|---|
| Source | Uniswap pools on Robinhood Chain | Exchanges, banks and trading firms |
| New price | Every minute | Every 200 ms |
| Stocks on Stellar | 41 of 47 | 46 of 47 |
| To use it in a product | $0.001 a price, no account | From $2,500 a month, on December 28, 2026 |
| In SplitProof | Live on testnet | Not connected yet |

For a pool with real money, Pyth is the established choice. Its prices also arrive signed, so it needs a contract like `signed-feed` that checks Pyth's format. PriceFeed is an outside service with its own code, and it has the same author as SplitProof. It runs on testnet, and its publisher is a single key.

## Use it in a Blend pool

List each stock once, then create the pool with SplitProof as its oracle. A Blend pool cannot change its oracle later, so this is for new pools.

```bash
stellar contract invoke --id $SPLITPROOF --source guardian -- list \
  --token $STOCK \
  --feed_asset '{"Other":"SNDK"}' \
  --source "{\"Registry\":\"$REGISTRY\"}" \
  --rules '{"close_before":21600,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":86400,"max_count_age":21600,"watch_for":259200}' \
  --expected '{"multiplier":"8000000000000000000","price":"7192800000"}'
```

`expected` is what the guardian checked outside the network: 8 shares per token, worth $719.28 in a feed with 7 decimals. Assets that are not listed go straight to the feed, so one address serves the whole pool.

These rules would have fitted SanDisk's split, which was recorded on Robinhood Chain 11 hours and 44 minutes ahead:

| Rule | Example | Why |
|---|---|---|
| `close_before` | 6 hours | Starts before the feed can quote new shares, here before early trading opens. If the feed only quotes regular hours, 15 minutes is enough |
| `max_count_age` | 6 hours | Shorter than the notice, so no split takes effect unseen |
| `max_mark_age` | 1 day | The price recorded before closing still counts at the opening |
| `max_move_bps` | 20% | How far the stock may move overnight. A tighter one tells smaller splits apart |
| `watch_for` | 3 days | How long a feed might still slip back |

## Limits

**What it trusts**
- The feed itself. SplitProof does not notice a wrong price when there is no split around. Comparing several feeds does, and it can sit in front of SplitProof.
- The feed has to quote one share. If it already quotes a token, the listing closes at the first split and stays closed.
- The reporters are trusted together. The registry on testnet has one, so use it to look, not to lend. A real one needs several that do not depend on each other.
- The guardian is trusted with the price. `list` catches its mistakes, not a stolen key. Use an account with several signers.
- The check bounds a wrong share count, it does not catch every one. If a source says 4.5 instead of 4, that is 12.5% off, it looks like a move of the stock, and it passes a 20% limit.

**When it needs the guardian**
- Splits whose size is close to the limit. With 20%, a 4-for-3 or a 5-for-4 split can be ambiguous, and a 10% stock dividend usually is. It can stay closed for up to `max_mark_age` before the split too. Once the guardian has opened a split like that, an old price is no longer recognized.
- A stock that really moves more than the limit across a split.
- A split announced later than `close_before`, or never. Nobody can mark a price in time.
- A split nobody marked. Until it closes, an early price for new shares goes unnoticed as well.

**What stays open**
- A stock that moves more than the limit just before a split can be taken for a price that is early. The listing then stays closed until the split.
- Only the last split is watched. If there are two within `watch_for`, a price from before the first one can go unnoticed.
- For changes of 2% or less, such as reinvested dividends, a mix-up of old and new prices can pass. It costs no more than the change itself.
- While a listing is closed nobody can start a liquidation. One that was already running keeps running, and in Blend its price reaches zero after 400 ledgers.
- Blend refuses prices older than 24 hours, so weekends need a feed that keeps publishing.
- Dividends paid in cash are out of scope.

**Where it stands**
- It runs on testnet, with tests and no external audit. Nobody uses it yet.
- The 47 stocks on Stellar are new and small: 292 accounts between them on December 28, 2026, and no Blend pool found that takes them. SplitProof is for whoever opens the first one.
- In the three stories, the stock, the dollar, the price feed and Blend's backstop fund are stand-ins. `contracts/share-token` shows the calls a token needs. It is not one to issue.

## Tests

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

GitHub runs all of it on every push, tests the page with `npm test` and builds it.

- `contracts/oracle/tests/rules.rs`: when a price is served and when it is not.
- `contracts/oracle/tests/compare.rs`: the comparison above.
- `contracts/oracle/tests/blend.rs`: both split stories, a whole liquidation and a real crash, in Blend's own pool contract with a classic asset.
- `contracts/share-registry/src/test.rs`: what enough reporters have to agree on.
- `contracts/signed-feed/src/test.rs`: which prices the feed takes, with a real signature from PriceFeed.
- `contracts/demo-stage/tests/stage.rs`: the whole demo with the compiled contracts, inside Stellar's limits for one transaction.

## Signing with a wallet

The page signs with a throwaway account unless you connect [Varial](https://varialwallet.com), the wallet that used to be called Freighter. It refuses to continue if Varial is not on testnet or signs with another account, if the transaction that comes back is not the one it asked for, or if Stellar's server asks for a signature on any call but the step's own, or a fee above 20 test XLM. It checks the call you sign, not every call that one makes inside.

If Stellar is slow, trying again sends the same signed transaction, so a step never happens twice in the same pools.

## What is where

| Folder | What it is |
|---|---|
| `contracts/oracle` | **SplitProof.** The part to reuse |
| `contracts/share-registry` | Share counts for classic assets |
| `contracts/signed-feed` | A price feed that anyone can update with signed prices |
| `contracts/share-token` | A SEP-41 token that keeps its own share count |
| `contracts/demo-*` | Stand-ins and setup for the demo |
| `vendor` | Blend's v2 pool contract as deployed on Stellar, with its MIT license |
| `web` | The page, the terminal demo, the stock checker and the price buyer |
| `scripts` | Deploy everything to testnet, list the real stocks, and report share counts |

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation, SanDisk, IBM, Robinhood, SODAX, Pyth or DTCC. "Stellar" is a trademark of the Stellar Development Foundation.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE).
