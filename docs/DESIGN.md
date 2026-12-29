# Design notes

What the [README](../README.md) leaves out.

## Step by step

1. Someone announces the split, with a date: the token itself, or the registry that keeps its share count.
2. Anyone calls `mark`, which records the last share price that belongs to the old count. What counts is when the feed published it, so marking an old price late does not make it recent.
3. The oracle closes `close_before` seconds ahead. If the feed seems to quote new shares even earlier, and there is a mark to tell, it closes right then.
4. Once the feed publishes a price from after the split, anyone calls `reopen`. It works only if a token is worth what it was with the new share count (within `max_move_bps`) and is not with the old one.
5. For `watch_for` seconds after that, a price that fits the old count again is refused.

## Choosing the rules

These would have fitted SanDisk's split, which was recorded on Robinhood Chain 11 hours and 44 minutes ahead:

| Rule | Example | Why |
|---|---|---|
| `close_before` | 6 hours | Starts before the feed can quote new shares, here before early trading opens. If the feed only quotes regular hours, 15 minutes is enough |
| `max_count_age` | 6 hours | Shorter than the notice, so no split takes effect unseen |
| `max_mark_age` | 1 day | The price recorded before closing still counts at the opening |
| `max_move_bps` | 20% | How far the stock may move overnight. A tighter one tells smaller splits apart |
| `watch_for` | 3 days | How long a feed might still slip back |

## A fund's vault

SplitProof reads a vault with `Source::Vault`. It works like any other listing, with two differences, because the shares of a vault also change with no announcement:

- **More shares never close it.** A nightly dividend, or a gift, only counts after a new value of the share, and after somebody calls `reopen`. Up to 2% enters with each new value. Until then the price goes by the lower count.
- **Fewer shares count at once.** If the issuer takes shares back, the price falls in the same ledger.

A dividend that was announced works like a split: the listing closes on its date, and opens when nine tenths of the shares are there and the new value fits them. **When the shares come first,** a feed can repeat the old value, and counting it with the new shares would count the dividend twice. So for a day after the date, the value has to be nearer to what the new shares explain than to the one before. Tried on the 184 real dividends, with a value between both:

| For a day after the date, the value has to be | Open the same day | Worst price, for a dividend of 2% or less |
|---|---|---|
| anything new | 184 | 1.89% too high |
| lower than before | 163 | 1.79% |
| **nearer to the new one** | **156** | **0.87%** |
| three quarters of the way | 143 | 0.46% |

The rest open the next day, and none needs the guardian. Without a mark, nobody knows the value before, so it always waits the day, and a dividend over 2% needs the guardian.

**What coming in costs.** Whoever comes in pays for the nights since the last payment, at least one, each as good as the best one of the last one or two weeks, and never more than 0.1% in all. Without that, somebody could come in a minute before the payment, leave a minute later, and take a part of a night they did not wait for. The vault learns the rate from the payments it gets, and never charges less for a night than the one it was created with, so two tiny gifts cannot erase the charge. A larger gift makes coming in dearer for some weeks, by 0.1% at most.

**What the announcer can do.** `announce`, up to 30 days ahead, and `correct` and `cancel` before the date. Nothing else. From the announcement until a week after its date nobody can come in, because funds count their holders before the value of a share falls, and because somebody could send the vault a gift that looks like the payment. A wrong announcement keeps deposits out, and the pool without a price, until a week after its date, and one after another keeps them out for as long as it goes on. Use an account with several signers.

**These rules would fit a fund like BENJI:** `max_move_bps` 200, because its value stays at $1, `close_before` 6 hours, and one day for `max_price_age`, `max_mark_age` and `max_count_age`. Blend itself refuses a price older than 24 hours, so a longer `max_price_age` changes nothing there.

## Why there is no price

`status` answers with one of these: `Closing`, `WaitingForPrice`, `NoMark`, `ValueMoved`, `Ambiguous`, `NewPrice`, `OldPrice`, `StaleCount`, `NoCount`, `Unannounced` or `NoPrice`. `Ready` means that anyone can call `reopen`. `npm run keep` reads it for every stock, does what anyone can do, and fails when only the guardian can go on.

## Eight crashes, one split

In the year to December 24, 2026, the 47 stocks on Stellar had one split. Eight times, one of them **opened 20% or more below its last close**, in daily prices from Yahoo Finance: HIMS on February 9 (-22.5%), RBLX on May 1 (-23.3%) and July 31 (-20.1%), AMC on June 23 (-23.6%), IBM on July 14 (-22.0%), INTC (-25.8%) and RDDT (-22.6%) on October 30, and WYFI on December 24 (-22.8%).

## Who else does this

Closing before a split and multiplying by the share count already runs with real money on other networks. What changes is who decides that it is safe to start again.

| | Before the split | Who starts it again |
|---|---|---|
| [Kamino Scope](https://github.com/Kamino-Finance/scope/blob/eff5d61b35f21246c02c263087c57f80238f52e7/programs/scope/src/oracles/chainlink.rs), Solana | Suspends the price 24 hours ahead | An operator approves the new share count. Small changes can pass by themselves |
| [Fluid](https://github.com/Instadapp/fluid-contracts-public/blob/main/contracts/oracleV2/stocks/clxStockOracle/SPEC.md), Ethereum networks | Freezes 24 hours ahead | Its team or governance, after checking the numbers. It also blocks jumps in price beyond -42% or +68% |
| [Chainlink Data Streams](https://docs.chain.link/data-streams/tokenized-asset-streams/handling-stock-splits) | Publishes the new share count and its date | Whoever integrates it, with a checklist |
| **SplitProof**, Stellar | Closes for the time each listing sets | Anyone, once the contract has checked the numbers. Its guardian, when they fit both counts |

On Robinhood Chain itself, Chainlink's feeds [already include the share count](https://docs.robinhood.com/chain/stock-token-apis/). SplitProof is for a feed that quotes one share, which is how stock prices are published almost everywhere else.

## Limits

**What it trusts**
- The feed itself. SplitProof does not notice a wrong price when there is no split around. Comparing several feeds does, and it can sit in front of SplitProof.
- The feed has to quote one share. If it already quotes a token, the listing closes at the first split and stays closed.
- The reporters are trusted together. The registry on testnet has one, so use it to look, not to lend. A real one needs several that do not depend on each other. A change of 2% or less enters without a mark, so reporters who agree to lie could move the count in many small steps.
- A signed price names the stock, the price and the time. It does not name the network or the feed's contract, so it is valid in every feed that trusts the same publisher.
- The guardian is trusted with the price. `list` catches its mistakes, not a stolen key. Use an account with several signers.
- The check bounds a wrong share count, it does not catch every one. If a source says 4.5 instead of 4, that is 12.5% off, it looks like a move of the stock, and it passes a 20% limit.

**When it needs the guardian**
- Splits whose size is close to the limit. With 20%, a 4-for-3 or a 5-for-4 split can be ambiguous, and a 10% stock dividend usually is. It can stay closed for up to `max_mark_age` before the split too. Once the guardian has opened a split like that, an old price is no longer recognized.
- A stock that really moves more than the limit across a split, or a fund that does it on top of its dividend.
- A split announced later than `close_before`, or after it took effect. Nobody can mark a price in time. A single change of 2% or less needs no mark, because Robinhood Chain announces its reinvested dividends only about ten minutes ahead.
- A split nobody marked. Until it closes, an early price for new shares goes unnoticed as well.

**When the price can be wrong**
- A split changes the price of a share, and the registry has not heard about it. The oracle has no way to tell it from a real move, so it passes the price on with the old count: an 8-for-1 split reads eight times too low, and healthy loans can be liquidated. A 1-for-10 reverse split reads ten times too high, and a pool can lend too much.
- That lasts until a report arrives. Then the price stops, and the guardian has to check it. If the reporters go silent, it stops by itself once the last report is older than `max_count_age`. If they keep confirming the old count, it does not.
- `a_split_that_nobody_reports_gives_a_wrong_price_until_the_report`, in [`rules.rs`](../contracts/oracle/tests/rules.rs), plays both cases. Several reporters who watch the origin on their own, and a `max_count_age` shorter than the notice of a split, are what keeps it from happening.

**What stays open**
- A stock that moves more than the limit just before a split can be taken for a price that is early. The listing then stays closed until the split.
- Only the last split is watched. If there are two within `watch_for`, a price from before the first one can go unnoticed.
- For changes of 2% or less, such as reinvested dividends, a mix-up of old and new prices can pass. Each one costs no more than the change itself.
- A listing or a vault that nobody writes to for 90 days is archived. Stellar restores it in the next transaction that uses it, which pays the fee.
- While a listing is closed nobody can start a liquidation. One that was already running keeps running, and in Blend its price reaches zero after 400 ledgers.
- Blend refuses prices older than 24 hours, so weekends need a feed that keeps publishing.
- Dividends paid in cash are out of scope. The vault keeps the ones paid in new shares.
- If about 30% of the holders leave a vault between the date of a dividend and its payment, the shares no longer match the fall, and the guardian has to open it again.
- A dividend that arrives more than a week after its date counts as one that nobody announced.
- If the issuer takes shares back by mistake and returns them, the price goes down at once, and needs several new values to climb back.
- If the fund takes back a payment it made by mistake, those who stayed also pay for what the ones who left took.
- In the three stories, the stock, the dollar, the price feed and Blend's backstop fund are stand-ins. In the live pool, the stock and the backstop fund are. `contracts/share-token` shows the calls a token needs, in the shape of [an open proposal for Stellar tokens](https://github.com/orgs/stellar/discussions/2073). It is not one to issue.
- The 47 stocks on Stellar are new and small: about 300 accounts between them in December 2026.

## Signing with a wallet

The page signs with a throwaway account unless you connect [Varial](https://varialwallet.com), the wallet that used to be called Freighter. It refuses to continue if Varial is not on testnet or signs with another account, if the transaction that comes back is not the one it asked for, or if Stellar's server asks for a signature on any call but the step's own, or a fee above 20 test XLM. It checks the call you sign, not every call that one makes inside.

If Stellar is slow, trying again sends the same signed transaction, so a step never happens twice in the same pools.
