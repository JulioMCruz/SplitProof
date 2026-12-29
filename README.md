# SplitProof

**Borrow against the funds and stocks on Stellar, and keep what they pay you.**

On December 26, 2025, TECHX, a WisdomTree fund, lost 4.75% of its value in a day. The fund was fine. Its yearly dividend had left the price of the share, and was payable four days later. A lending pool only looks at the price. It sees a crash, and it can sell the collateral of a loan that was healthy the evening before. Then the dividend arrives in new shares, $47,665 on every $1,000,000. The pool does not count them as the borrower's, so its insurance fund gets them.

SplitProof is two contracts in front of a [Blend](https://www.blend.capital) v2.1 pool, with the pool's own code left as it is. A **vault** holds the shares, so what they pay stays with the borrower. A **price oracle** makes the pool wait while the dividend is on its way, so nobody can sell the loan's collateral because of it. On Stellar testnet, two borrowers went through a day like that, each with $11,990 of a test fund and a loan of $10,000 that they paid back. In Blend alone the borrower [was left with $11,274.56](https://stellar.expert/explorer/testnet/tx/e83e4b3693cee2fa08e8ed1ebe2d29d8cf9d7f32ae2316c9e571ff3434c35835), and with SplitProof [with $11,991.49](https://stellar.expert/explorer/testnet/tx/e118df9b76550d392cd0145fa36df18f3c387ae8e982719ca370815ddcfcef04). That is **$716.93 more**. A separate test on your own computer, with $1,000,000 and a smaller part sold, ends with $946,771 in Blend alone and $998,917 with SplitProof, which is $52,146 more.

Keeping the dividend is half of the problem. The pool also has to know when a price can be trusted, because a dividend, a split and a crash can look the same. An announced dividend or split changes two numbers, and not at the same moment: what a share is worth, and how many shares a token stands for. While only one of them has changed, the oracle gives no price. When both have, it multiplies them, and if the result is close to the value before, the price starts again. [Over the 85 splits and stock dividends](contracts/oracle/tests/real_splits.rs) these stocks have had since 1970, no price it gave was more than 5% off. A simpler rule, a pause when the value jumps 20%, lets a wrong value through in 5 of them. In 76 anyone can start the price again, and 9 wait for a person, the guardian.

**Who can use it first:** whoever opens a Blend pool for the 47 stock and fund tokens on Stellar. SPY, QQQ, SGOV and SanDisk are among them, any contract can hold them without asking, and for 17 of them a token already stands for more than one share. [In a test](contracts/oracle/tests/mainnet_stock.rs) with the real SanDisk token, on a local copy of the main network, each token stands for eight shares, and 10 of them back a loan of $4,602. A pool that takes a token for one share lends $575. My price feed on testnet covers 40 of the 47. Only the borrower signs. A fund like BENJI, which approves each holder, has to approve the vault as well. I wrote [the proposal for its issuer](docs/ISSUER.md) and simulated that approval on the main network, where it goes through. It has not been sent, and there is no vault on the main network yet.

**[Try it in your browser](https://splitproof-oracle.vercel.app).** It runs on Stellar testnet and needs no wallet. [One button](https://splitproof-oracle.vercel.app/#check) reads those two accounts and 12 more results from testnet again, and compares them with what the page says.

| What happens to the shares | Blend alone | Blend with SplitProof | Live on testnet |
|---|---|---|---|
| **A fund pays a dividend and its value falls.** $1,000,000 of TECHX, with a loan of $834,000 | The loan is liquidated. The borrower ends with **$946,771** | The loan stays open. The borrower ends with **$998,917**, after interest | A day like that with $11,990 of a test fund. Blend alone [puts the healthy loan up for sale](https://stellar.expert/explorer/testnet/tx/21efb579ba9ad8474f1d166efb51bbda0ef5a21badde169583d58aa673e187db), and [$11,274.56](https://stellar.expert/explorer/testnet/tx/e83e4b3693cee2fa08e8ed1ebe2d29d8cf9d7f32ae2316c9e571ff3434c35835) is left. With SplitProof [the same attempt is refused](https://stellar.expert/explorer/testnet/tx/321605e4daca3c6c3771cfea0af7cf48547dbcb3f0ab4f0849fe33e5ede635b0), and [$11,991.49](https://stellar.expert/explorer/testnet/tx/e118df9b76550d392cd0145fa36df18f3c387ae8e982719ca370815ddcfcef04) is left |
| **A stock splits.** SanDisk, 8 for 1, with a loan of $4,000 and a request for $20,000 more | The pool ends **$16,807** short | $0 short | [One transaction](https://stellar.expert/explorer/testnet/tx/539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322) asks both pools for $20,000 more. Blend alone lends it |
| **A money fund pays every night.** $1,000,000 of BENJI, with a loan open for 365 days | **$36,785** goes to the insurance fund | The borrower keeps it | One night: [1,000,000 shares](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) come back, or [1,000,113.30](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |
| **A fund really falls 20% on the day of its dividend.** $1,000,000 of TECHX, with a loan of $850,000 | It can be liquidated at once. The lender misses **$88,032** | The pool waits, a week at most. The lender misses **$51,166**, because the dividend stays with the loan, or $90,191 if it never arrives | Only in [a test](contracts/oracle/tests/dividend.rs). With a loan of $700,000, nothing is missing in either pool |
| **A fund really loses 3%,** with $1,000,000 in the pool and a loan of $840,000 | Liquidated. The lender is paid in full | Liquidated just as fast. The lender is paid in full | A smaller loan, liquidated [in Blend alone](https://stellar.expert/explorer/testnet/tx/541325ac2d557004a7f8c6b3bd7b19a890166d18999c9a05fdb754d4a06de914) and [with SplitProof](https://stellar.expert/explorer/testnet/tx/9d2737632ada39f9b268375d7b613f7dcf879d61433e7ffceaeb3ce6ba1fadf9). Of $10,700, the lender got back [$10,700.04](https://stellar.expert/explorer/testnet/tx/4b8e08d31859fc168c8cc6d498e96ee085e0261e2fddc17ffa7a35ded2aa3362) and [$10,700.04](https://stellar.expert/explorer/testnet/tx/afacb06d861d443f171be0b2539ff1a07ada1bcbf0cdad3cdb26ea2be43fa79f) |

The two columns in the middle come from tests that run Blend's own pool contract, and `make proof` prints them. The dividends in them are real. BENJI's are the [359 payments](contracts/oracle/tests/data/benji-year.txt) it made that year on Stellar's main network, and TECHX follows [its published calendar](https://www.wisdomtree.com/-/media/us-media-files/documents/resource-library/fund-reports-schedules/schedule/distribution-schedule-2025---digital-funds.pdf). In that row the size of the loan matters: below about $814,000 it is not liquidated, and only the dividend is lost. Blend sends to its insurance fund whatever tokens the pool holds beyond its books, as soon as anybody calls its `gulp` function. In the row of the stock, "Blend alone" is a pool whose oracle multiplies the latest price by the latest number of shares.

The runs on testnet use smaller amounts and test shares. Each of their transactions is listed in [docs/RECEIPTS.md](docs/RECEIPTS.md).

## Why I built it

Most lending in crypto was built for tokens whose price just goes up and down. Funds and stocks also pay dividends and split, and a contract that only looks at the price can close a healthy loan. They are already on Stellar, so I wanted to build the piece that understands them.

## How it works

```mermaid
flowchart LR
    issuer["The fund<br>pays 113 new shares"] --> vault["<b>Vault</b><br>1,000,113 shares<br>for 1,000,000 vault tokens"]
    you["You"] -->|"put in shares"| vault
    vault -->|"vault tokens"| pool["Blend v2.1 pool"]
    nav["Value of a share"] --> sp{{"<b>SplitProof</b><br>Do both numbers belong together?"}}
    vault -->|"shares per token"| sp
    sp -->|"yes: $1.000113"| pool
    sp -->|"no: no price"| pool
    pool -->|"dollars"| you

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    class vault,sp good
```

**The vault.** You deposit fund shares and receive vault tokens, which the pool takes as collateral. Dividends land in the vault, so each token comes to stand for more shares, and when you repay and withdraw you take your part of all of them. The vault has no owner and no upgrade function. Shares leave when somebody burns tokens, or when the fund's issuer takes them back.

A new depositor pays for the nights the fund still owes, so arriving a minute before a payment earns nothing. For a large dividend, an account called the announcer gives the date ahead of time, and the vault takes no deposits from then until a week after it. That account has no way to move shares.

**The oracle.** When the value of a share falls, there are four cases:

| What happened | What the pool gets |
|---|---|
| A dividend was announced, and the new shares arrived | [The new value](https://stellar.expert/explorer/testnet/tx/34cf969792eebe62d0a507db5ba19ea795fbe49aeb06e326c8fef1df9cf5b9aa), counting the new shares. The loan is as safe as before |
| No dividend was announced | The lower value at once, so the pool [can liquidate](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db) |
| A dividend was announced, and the fall and the payment do not match | [No price](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2) until they do. [Repaying](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1) still works |
| A dividend was announced, and the fund really crashes on the same day | No price until the dividend arrives and the guardian, the account that lists the fund, checks the new value. If it never arrives, the lower value counts after a week. The size of the loan has to cover that wait, and [this table](docs/INTEGRATION.md#a-crash-on-the-day-of-a-dividend) says how much each size covers |

I ran this on the 184 dividends that 12 WisdomTree funds have paid since 2022. The announcement in each test uses only what is known before the fall, and SplitProof reached the right value after all of them without anybody's permission. On average, those funds paid $36,207 on every $1,000,000 in 2025.

**Stocks.** A split is the same problem with bigger numbers. When SanDisk split 8 for 1 on November 20, 2026, its price and the number of shares in a token changed at different moments. In between, a pool that multiplies the two is off by a factor of about eight. [docs/SPLITS.md](docs/SPLITS.md) has that story, with a comparison against six simpler rules over 294 splits, and [a testnet pool](https://stellar.expert/explorer/testnet/contract/CAJOBE4VPAX3XQRM43HT7M2C4DBVIQZI56JUNGJ2KS4OOP6MWIAK46SM) that lends on SanDisk at today's price.

## How to run

**In the browser.** Open [the demo](https://splitproof-oracle.vercel.app) and press **Run it on testnet**. It opens two real Blend pools with the same loan, and a fund loses 4.75% of its value to a dividend. Blend alone puts the loan up for sale, and with SplitProof the borrower goes home with the dividend. **One night of BENJI** does the same with an ordinary night. [The second page](https://splitproof-oracle.vercel.app/splits.html) does it with a stock that splits.

**On your computer.** `make proof` needs Rust and no keys, and prints the amounts of the table above:

```text
Each fund starts with $1,000,000               Blend alone                                           Blend with SplitProof
BENJI, the 359 payments of a year              the borrower gets $0.00                               the borrower gets $36,784.83
A fund that pays once a month, one month       the borrower gets $0.00 of $2,988.38                  the borrower gets $2,988.38
TECHX, from its fall to its payment            the borrower has $946,771.46, a liquidator $5,408.34  the borrower has $998,917.38
TECHX really falls 20% more, loan of $700,000  the lender misses $0.00                               the lender misses $0.00, dividend or not
TECHX really falls 20% more, loan of $850,000  the lender misses $88,032.02                          the lender misses $51,165.91, or $90,191.06 with no dividend
12 funds, all 184 dividends since 2022         $36,206.67 a year to the insurance fund               theirs, and the right price after 184 of 184
A stress test: BENJI at $0.97                  the lender gets $1,000,263.11 of $1,000,000.00        the lender gets $1,000,263.11 of $1,000,000.00
Borrow against 10 real SNDK                    lends $575, one share a token                         lends $4,602, eight shares
Real SNDK splits 8 for 1                       the pool ends $16,807.24 short                        the pool ends $0.00 short
All 85 splits of the stocks on Stellar         price times shares is wrong in 82 of 85               0 wrong: 76 open alone, 9 wait
```

**From the terminal, on Stellar's networks.** With Node 22.18 or later, and no keys either:

```bash
cd web && npm ci

npm run dividend     # one night of BENJI, in both pools
npm run fund-day     # a fund falls 4.75%: a dividend, a crash, and a mismatch
npm run whole-day    # the large dividend until both borrowers are home. Takes 17 minutes
npm run issuer-day   # the issuer takes shares back and freezes the vault
npm run liquidation  # a crash, from the first bid to the last withdrawal. Takes 17 minutes
npm run crash-alone  # the same crash in Blend alone. Takes 17 minutes
npm run stocks       # the 47 stock and fund tokens on the main network, and who may hold them
npm run nights       # what BENJI paid each night of December, read from the main network
npm run approval     # the call a fund's issuer would sign, simulated with the real BENJI
npm run verify       # checks the contracts, balances and transactions recorded here
```

## Who it is for

- **Somebody who holds a fund or a stock on Stellar** and needs dollars without selling it. The shares keep earning while they back the loan.
- **Whoever opens a Blend pool for those assets.** A pool can never change its oracle, so it has to be right about dividends and splits from the first day.
- **The issuer,** whose shares become useful as collateral under its own rules. It can still approve, freeze and take back.

Real-world assets on Stellar passed $6 billion on December 17, and the Stellar Development Foundation [says what comes next](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review): "a tokenized fund share posted as collateral". There is little of that so far. On October 16, RedStone counted [$4.2 million behind loans, out of $3.56 billion](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/). That is about 0.1%. Outside of pools it has started: Nonco used BENJI on Stellar as collateral for a derivatives trade, and [kept earning on it](https://stellar.org/case-studies/nonco).

Others are working on the same problem on other networks. On December 28, [a proposal to Morpho](https://forum.morpho.org/t/rfc-curb-grant-request-a-market-hours-oracle-any-curator-can-deploy-for-morphos-xstock-markets/2637) asked for a grant that includes a rule like this one for stocks: keep the price paused until it shows both parts of a split.

## What is real, and what is a stand-in

| Real | Stand-in |
|---|---|
| The pool contract of Blend v2.1, byte for byte what [an open pool](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO) on the main network runs | The fund, tFUND. It has BENJI's switches: its issuer approves every holder and can take shares back |
| Circle's test dollars, bought on Stellar's own exchange | The value of a share, which the demo publishes |
| The rate BENJI paid on December 27, 2026, and last night's payment, read from the main network | Blend's insurance fund. A small contract counts what the pool sends it, so the demo holds no BLND |
| The value of TECHX before and after December 26, 2025, and its dividend | The dates. A night takes seconds |
| Every transaction, on testnet | Franklin Templeton and WisdomTree have no part in this |

To open a pool of your own with it, follow [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Limits

- **Testnet only, with no external audit.**
- **Some issuers decide.** The vault cannot hold a share of a fund like BENJI without its issuer's approval. The 47 stock and fund tokens do not need it today, though their issuer could change that.
- **Only dividends paid in new shares.** A fund that pays in dollars is out of scope.
- **A dividend above 0.1% has to be announced** before the fund counts its holders. If it was not, or it arrives more than a week late, somebody who deposits late can take a part of it, and the fall looks like a crash.
- **The announcer is trusted** to be right and on time. A wrong announcement leaves the pool without a price, and the vault without deposits, until a week after its date.
- **A real crash while a dividend is on its way** has to wait. If the dividend arrives, it explains only a part of the fall, and the guardian has to open the price again. If it does not arrive, the lower value counts a week after its date. No liquidation can start before that, so the size of the loan has to cover everything the value falls in that week. A loan of 70% is covered through a real fall of 25%, even without the dividend, and one of 85% through 10%. [The table](docs/INTEGRATION.md#a-crash-on-the-day-of-a-dividend) has the rest.
- **Vault tokens move freely.** An account the issuer has not approved can hold them or win them in a liquidation, and has to be approved to take the shares out.
- **The feed, the guardian and whoever reports share counts are trusted.** SplitProof compares numbers around a dividend or a split. The rest of the time it passes the feed's price on.
- **The stock pool on testnet** reads its prices from PerkOS PriceFeed, a service I run whose code is not in this repository. Any SEP-40 feed that quotes one share can take its place, and the other demos do not use it.

## Tests and code

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

There are 174 tests of the contracts. The vault's include random deposits, payments and withdrawals that never take from the others. The oracle's play the night, the dividend, the crash and the mismatch inside Blend's own contract, and a year of payments with the real BENJI.

| Folder | What it is |
|---|---|
| `contracts/vault` | The vault |
| `contracts/oracle` | SplitProof, the price oracle |
| `contracts/share-registry` | Share counts for stocks that cannot answer themselves |
| `contracts/signed-feed`, `contracts/feed-router` | A feed that anyone can update with signed prices, and several feeds behind one address |
| `contracts/*-stage`, `contracts/demo-*`, `contracts/share-token` | Stand-ins and setup for the demos |
| [`vendor`](vendor/README.md) | The pool contract of Blend v2.1, which is the v2.0.0 release deployed again |
| `web` | The page, and the commands above |
| `scripts` | Deploy everything to testnet, and open a pool |

[docs/DESIGN.md](docs/DESIGN.md) explains the rules one by one and the rest of the limits.

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE). The market data in `contracts/oracle/tests/data` belongs to the sources named in each file.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation, Franklin Templeton, WisdomTree, Circle, Blend, SanDisk, Robinhood, Nonco or any other company named here. "Stellar" is a trademark of the Stellar Development Foundation.
