# SplitProof

**Borrow against the funds and stocks on Stellar, and keep what they pay you.**

On December 26, 2025, a healthy fund fell 4.75% in a day. It had just paid its owners a dividend. To a [Blend](https://www.blend.capital) lending pool that looks like a crash, so it could sell a borrower's shares. And the dividend itself, $47,665 on every $1,000,000, would go to the pool's insurance fund, not to the borrower.

Funds pay dividends and stocks split. A pool only sees a price that moved. **SplitProof** gives it the rest: a vault that keeps every new share for the borrower, and a price oracle that answers only when the number of shares and the value of a share belong together. The pool is Blend, unchanged.

**[Try it in your browser](https://splitproof-oracle.vercel.app)**: two loans on Stellar testnet in 37 seconds, with no wallet. Or run `make proof`: 25 seconds, and [every amount of this table](#how-to-run) comes out of the test that measures it. The last column already runs on testnet, with test shares, and every link is a receipt.

| What happens to the shares | Blend alone | Blend with SplitProof | Live on testnet |
|---|---|---|---|
| **They pay, and their value falls that day.** $1,000,000 of TECHX, the fund of that December 26, with a loan of $834,000 | Liquidated. The borrower ends with **$946,976** | The loan stays open. The borrower ends with **$1,000,042** | Blend alone [puts a healthy loan up for sale](https://stellar.expert/explorer/testnet/tx/dc360bec08d67ff174c81e3fbf5bdd72a3a1055fa1e9faf09e75dc07c583c272). With SplitProof [the same attempt is refused](https://stellar.expert/explorer/testnet/tx/e163edf1a054926ed57369a1cc0497e4e50722c449ac6f2cc0e2708e2b78e6d8) |
| **They split.** SanDisk, 8 for 1, with a loan of $4,000 | The pool ends **$16,807** short | $0 short | [In one transaction](https://stellar.expert/explorer/testnet/tx/539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322), Blend alone lends $20,000 more and SplitProof refuses |
| **They pay every night.** $1,000,000 of BENJI, a money fund, with a loan open for the last 365 days | **$36,785** goes to the insurance fund | The borrower goes home with it | One night: [1,000,000 shares](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) come back, or [1,000,113.30](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |
| **They really crash.** A fund falls 3%, with $1,000,000 lent | The pool liquidates. The lender gets everything back | The same, at once | [Liquidated](https://stellar.expert/explorer/testnet/tx/9d2737632ada39f9b268375d7b613f7dcf879d61433e7ffceaeb3ce6ba1fadf9), and [the lender got](https://stellar.expert/explorer/testnet/tx/afacb06d861d443f171be0b2539ff1a07ada1bcbf0cdad3cdb26ea2be43fa79f) $10,700.04 of $10,700 |

Every amount comes from Blend's own code. The dividends are real: BENJI's are its [359 payments](contracts/oracle/tests/data/benji-year.txt) of that year on Stellar's main network, and TECHX's is public. On $1,000,000, [12 such funds](contracts/oracle/tests/data/fund-dividends.txt) paid $36,207 on average in 2025.

**The 47 stock and fund tokens on Stellar need nobody's approval**, among them SPY, QQQ, SGOV and SanDisk. Any contract can hold them today, and 17 of them already stand for more than one share, through dividends and a split. [A test](contracts/oracle/tests/mainnet_stock.rs) borrows against the real SanDisk token, on a copy of Stellar's main network, and only the borrower signs.

A fund that approves every holder, as BENJI does, has to approve the vault too. [The proposal is written](docs/ISSUER.md): `npm run approval` builds the one transaction for the real BENJI, and Stellar's main network accepts it in a simulation. Nobody has signed it yet. SplitProof runs on testnet and has no external audit yet.

## How to run

**[In your browser](https://splitproof-oracle.vercel.app)**, on Stellar testnet, with no wallet and nothing to install. Press **Pay the dividend**: two loans in two real Blend pools, one night of dividends at the real rate, and both borrowers take their shares home. [The other page](https://splitproof-oracle.vercel.app/splits.html) does the same with a stock that splits 8 for 1, and nobody has to approve anything. Every step has its receipt.

**The numbers above, on your computer.** `make proof` needs only Rust, and no keys:

```text
Each fund starts with $1,000,000          Blend alone                                           Blend with SplitProof
BENJI, the 359 payments of a year         the borrower gets $0.00                               the borrower gets $36,784.83
A fund that pays once a month, one month  the borrower gets $0.00 of $2,988.38                  the borrower gets $2,988.38
TECHX, the day of its dividend            the borrower has $946,975.92, a liquidator $5,408.34  the borrower has $1,000,041.82
12 funds, all 184 dividends since 2022    $36,206.67 a year to the insurance fund               theirs, and the right price after 184 of 184
BENJI really falls, to $0.97              the lender gets $1,000,263.11 of $1,000,000.00        the lender gets $1,000,263.11 of $1,000,000.00
Borrow against 10 real SNDK               lends $575, one share a token                         lends $4,602, eight shares
Real SNDK splits 8 for 1                  the pool ends $16,807.24 short                        the pool ends $0.00 short
All 85 splits of the stocks on Stellar    a wrong price in 82 of 85                             0 wrong: 76 open alone, 9 wait
```

**On Stellar's networks**, with only Node 22.18 or later and no keys:

```bash
cd web
npm run night      # last night's BENJI dividend, read from Stellar's main network
npm run nights     # the same for every night of December. With `-- --year`, all 359 payments of a year
npm run stocks     # the 47 stocks: how many shares each one stands for, and who can hold them
npm run approval   # what a fund's issuer signs, simulated on the main network with the real BENJI
npm run dividend   # the two loans above, on testnet, with their receipts
npm run fund-day   # a fund falls 4.75%: a dividend, a crash, and numbers that disagree
npm run liquidation # a real crash, until everybody is home. It takes 17 minutes
npm run issuer-day # the issuer takes shares back and freezes the vault. The loan can still be paid
npm run verify     # the deployed code, the vault's shares and every balance, checked again
```

## Who it is for

| Who | The moment | What SplitProof gives them |
|---|---|---|
| **Somebody who owns a fund or a stock on Stellar** | Needs dollars and does not want to sell | A loan, and everything the shares pay meanwhile |
| **Whoever opens a Blend pool for it** | Has to choose a price oracle, once and forever | One address that knows about dividends and splits. The pool's code stays the same |
| **The issuer** | Wants its shares to be useful on Stellar | Its shares work as collateral under its own rules. It can still approve, freeze and take back |

- **The shares are already here.** Stellar holds over $3 billion in real-world assets. The Blend pools that take them hold [about $2 million](https://blog.redstone.finance/2026/08/26/from-issuance-to-markets-pricing-rwas-on-stellar/).
- **It is the next step Stellar names.** "A tokenized fund share posted as collateral, financed in repo", says [the review of 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review) of the Stellar Development Foundation.
- **Companies already do it by hand.** Nonco used BENJI on Stellar to back a derivatives trade with SwapGlobal, and [kept earning on it](https://stellar.org/case-studies/nonco). In a pool, today, that income goes to the insurance fund.

**Who has to say yes.**

- **For the 47 stocks and funds: nobody.** Today their issuer has every switch off, so a pool can hold them like any other token. `npm run stocks` reads it from the main network.
- **For a fund with approved holders: its issuer, once.** It approves the vault in [one transaction](https://stellar.expert/explorer/testnet/tx/4ac64486bad37e20cee2602afcc775deb768cca4d6fa34f72a0006ef93a803d6), and no share moves. For the real BENJI, Stellar's main network accepts it [in a simulation](docs/ISSUER.md). Nobody has asked for the signature yet, and no vault is on the main network.
- **The issuer keeps its control.** With a fund that has BENJI's switches, on testnet, it [took back 102 of 510 shares](https://stellar.expert/explorer/testnet/tx/3c3791cd041b22cabf008bfc79d28d9766d95629b3d92e260152b96b35207d16) from the vault, and the price fell at once. It [froze the vault](https://stellar.expert/explorer/testnet/tx/66a91c4b7dd505d88f729265715a1255f4aab4296fea4823c668920c7905f570), and there was no price. The borrower [could still pay back](https://stellar.expert/explorer/testnet/tx/c5d6db619d7983f13be208e8d377c9f2f859363198e24c3b5781747262f8112c). `npm run issuer-day` does it again.

## A whole year with a real fund

[`mainnet.rs`](contracts/oracle/tests/mainnet.rs) runs the vault, SplitProof and two Blend pools on a local copy of Stellar's main network from December 28, 2026. BENJI is the example because it pays on Stellar every night, in new shares, for anybody to check. The copy has [BENJI's own contract](https://stellar.expert/explorer/public/contract/CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A), its issuer's real switches, Circle's real USDC, and the code of an [open Blend pool](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO), byte for byte.

| With the real BENJI, 1,000,000 shares | Blend alone | Blend with SplitProof |
|---|---|---|
| The year to December 27, 2026: [359 payments](contracts/oracle/tests/data/benji-year.txt), with the loan open all along | 1,000,000 come back | **1,036,784.83** come back |
| Only the [27 nights](contracts/oracle/tests/data/benji-nights.txt) of December | 1,000,000 | 1,002,988.38 |
| The issuer has not approved the vault | | BENJI itself refuses the deposit |
| The issuer takes shares back | | The price falls at once |
| Its approval, simulated on the main network itself | | [It works](docs/ISSUER.md). Only the signature is missing |

Nobody announced anything in that year, and the pool lent again after every payment. In that copy, the borrowers, their balances and every signature are made up, also the issuer's: Franklin Templeton has approved nothing. `cargo test --test mainnet` runs it without a network, and `node web/src/snapshot.ts` compares the copy with the main network.

## Live on testnet

Here the fund is a stand-in and everything else is live. One night of dividends, on two pools with the same loan, and every link is a transaction. A year of nights like this one is the 36,784.83 shares above.

| One night at BENJI's rate | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves whoever holds its shares | [the borrower and the pool](https://stellar.expert/explorer/testnet/tx/63c67729c781c59040b8a17c5dc08b657f1c9b8e18b4aabc52179c27e6e9ed28) | [the vault](https://stellar.expert/explorer/testnet/tx/4ac64486bad37e20cee2602afcc775deb768cca4d6fa34f72a0006ef93a803d6) and the borrower |
| 1,000,000 shares go in | [into the pool](https://stellar.expert/explorer/testnet/tx/b987b39003b5b44fca40010a90ad2a1d8379052de3abf973532a5aee857b065b) | [into the vault](https://stellar.expert/explorer/testnet/tx/bd5a120e47ef163855ab1c9154d88cebaea8e7b9a7c42665a4d6aae663a406a1) |
| Borrow $5,000 | [borrowed](https://stellar.expert/explorer/testnet/tx/792616f2d284817f9cee7a3b03d99059340d332f4c92b011077670f10fcb30e6) | [borrowed](https://stellar.expert/explorer/testnet/tx/88788e21dd86b1c4b67a1a074ea6b93bdb836cc360046acc0274a757cdbac526) |
| The fund pays 113.30 new shares to each side | [paid, and gone to the insurance fund](https://stellar.expert/explorer/testnet/tx/ab35d3e7a333b909e756f59fe79935d1843d7603711b2df3951bb7a6eb1986a1) | the same transaction, and [the price takes them in](https://stellar.expert/explorer/testnet/tx/bd8e0b45584a3a96278b10a1346c64017a9d71d168598609b81394c9840c384d) |
| Pay back | [paid back](https://stellar.expert/explorer/testnet/tx/b5e61dff1db0a585e0a6871fb81c6f2f2b66d6304b35e4065e234472711ccf94) | [paid back](https://stellar.expert/explorer/testnet/tx/f8c866c047e333c139618c3d18d823801d2d5486ea26c35f8bbcde363709646d) |
| Shares that come back | [1,000,000](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) | [**1,000,113.30**](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |

The day when a fund pays a dividend and its share falls 4.75%, with the same healthy loan in both:

| 500 shares, and a loan of $10,000 | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves | [the borrower](https://stellar.expert/explorer/testnet/tx/e9f993c9326a1bbb65de2dd268b3824cab643d7667798566b3914ef647c4e6e0) and [the pool](https://stellar.expert/explorer/testnet/tx/48477650bbcd623c8e0c6e997f14db8ef9242b691e3517f58c8c6b8444868390) | [the vault and the borrower](https://stellar.expert/explorer/testnet/tx/abaead62db099469e1cae07c0459a39cbe70dbdbdc3a6240ad5895fd98feb4ae) |
| Borrow | [borrowed](https://stellar.expert/explorer/testnet/tx/08c2854e3b47d515dd2b9f8c46974858e76a056e886a076d2813fa691a4b5cd9) | [borrowed](https://stellar.expert/explorer/testnet/tx/25cb1c73625a8decb7d4e7ecd5cf377707bba1d6d1799562d2d2bbb663b46030), and [the dividend is announced](https://stellar.expert/explorer/testnet/tx/c187750c0cffbe0d7a9a3526b36623d486c04ab2dcb3e3657acf316d58c8dcad) |
| The value of a share falls | [fell](https://stellar.expert/explorer/testnet/tx/4aef53fa2dc83f7a04e56986cf60672d64174955b9187e74aee73a71497f93b8) | the same transaction |
| Somebody tries to liquidate the loan | [**it works**](https://stellar.expert/explorer/testnet/tx/dc360bec08d67ff174c81e3fbf5bdd72a3a1055fa1e9faf09e75dc07c583c272) | [**refused**, there is no price](https://stellar.expert/explorer/testnet/tx/e163edf1a054926ed57369a1cc0497e4e50722c449ac6f2cc0e2708e2b78e6d8) |
| The dividend arrives, and somebody tries again | | [paid](https://stellar.expert/explorer/testnet/tx/001b22d3478366c866acc95e708b25936eec01e16d8514cf00bf8dfc72cc3ad4), [new price](https://stellar.expert/explorer/testnet/tx/34cf969792eebe62d0a507db5ba19ea795fbe49aeb06e326c8fef1df9cf5b9aa), and [**refused**, the loan is healthy](https://stellar.expert/explorer/testnet/tx/904ef35d6c189a4739201de2f5f9799928df019646e6bf44d5b6ab38b248a947) |
| Pay back | | [paid back](https://stellar.expert/explorer/testnet/tx/07097b9f6f1384cde928b82c5b850bf5f774d82de5e27c0291f8331709885b9b) |

The same fall with SplitProof, when it is not a dividend:

- **It is a real crash:** [approval](https://stellar.expert/explorer/testnet/tx/092dc0a9826694051cc691ce35d20a1c60973cd1efd9ec9d552030b61a941102), [loan](https://stellar.expert/explorer/testnet/tx/b893d123673d874e6db2dbcfcddc857f92c6215939c9a75ce8977cba0896a932), [fall](https://stellar.expert/explorer/testnet/tx/3f6f022112cdf0d6d48b94cdd76e0aeba68330067ec7a549a97a79e40912e631), [liquidation](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db). The pool can liquidate at once.
- **Only a tenth of the new shares arrives:** [approval](https://stellar.expert/explorer/testnet/tx/432b32b68b3c678e9ab60c898a95b9aab14ca4c5016c5e485736e696e8aa4f51), [loan](https://stellar.expert/explorer/testnet/tx/21268ab8bd6dc4b112542f5cb45d6971a5d94e78a986cb907f5ce0d92ca8fa28), [announcement](https://stellar.expert/explorer/testnet/tx/b206d7297addadc5ac57ebfb0157351da5c2e9c57ebc1a8d63dd21dacf9c88c0), [fall](https://stellar.expert/explorer/testnet/tx/9eaa53afcf0c3a5537f29a622ab5381c6fc1c7d7d4cab03b110fb5b9422ff1a5), [liquidation](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2), [dividend](https://stellar.expert/explorer/testnet/tx/7916d843358d3fafa50fa81c406982e1d29d5926f3babbee07e7f6b28aa2aaac), [liquidation](https://stellar.expert/explorer/testnet/tx/1923d5f7156341c188bc1d1261d3ee5877c189f2229dc1e545b513ea47079a12), [pay back](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1). There is no price, and paying back works.
- **A real crash, until everybody is home:** [approval](https://stellar.expert/explorer/testnet/tx/ae136f5d1fd7916dc25386a8b9847966f791d1d022289f141c0ed35d13b964cf), [liquidator approved](https://stellar.expert/explorer/testnet/tx/81a5ca9d8b44385d391a9187f7bc29af486a680af2f63f7670c167b254341431), [loan](https://stellar.expert/explorer/testnet/tx/cce1e078ad82245a88900c8e855f64a93466b6e0223698d1f862e409442d94dc), [fall](https://stellar.expert/explorer/testnet/tx/0f09f14cd841e12e2f03f3eb2cefc2aef5f1bbf04ffa2c5a618c90dcf072d95b), [sale](https://stellar.expert/explorer/testnet/tx/859e3ffde124c42039f6500b318fbe48be8695afcb3452de3fd4d0abe19fcb4f), [liquidation](https://stellar.expert/explorer/testnet/tx/9d2737632ada39f9b268375d7b613f7dcf879d61433e7ffceaeb3ce6ba1fadf9), [shares](https://stellar.expert/explorer/testnet/tx/50f8e1f2f3eb71db8494d22d0794ce1c949abf580ff5673c3882e3fc89b2f0b2), [pay back](https://stellar.expert/explorer/testnet/tx/6a02e722009641a1bf5a3167f8f63c83d00d5f5fcb205c1245a09ba82b6dd20e), [way home](https://stellar.expert/explorer/testnet/tx/64ed63a1aba22fde59e7554e4865559833cb1b02d1b94e82587b1f225165c990), [lender](https://stellar.expert/explorer/testnet/tx/afacb06d861d443f171be0b2539ff1a07ada1bcbf0cdad3cdb26ea2be43fa79f). A liquidator that the fund approved paid $6,000.03 and left with shares worth $6,113.25. The borrower paid the rest and took home the shares that were left. The lender put in $10,700 and got back $10,700.04.

These are the contracts of that night: [the vault](https://stellar.expert/explorer/testnet/contract/CDBZBQWY4ALKMPLHC6UCXQP33RSDHKCBDGWIJTGTLZ6VUPZAX6B2VFLG), [SplitProof](https://stellar.expert/explorer/testnet/contract/CCIV2MIPOCK5UBEKQJ56CFSL626VDBPZQ7OU25YQ2WTEWNPEM4YUQYMI), [the pool that takes the vault's token](https://stellar.expert/explorer/testnet/contract/CDM4TINAKXRMQ2AIHM5NCM2SFMUFQ5AYT3W67IQB2ZIU2YOWMBS3CI3S) and [the one that takes the shares](https://stellar.expert/explorer/testnet/contract/CALPCBLXN4VVBZS67AL6DUJ6ODT37V3735YY5GNRIRPMNIHQTQWNOFTY). Every run makes its own, so nobody's demo depends on anybody else's. `npm run verify` compares their code with the code in this folder, checks that each vault holds the shares its tokens stand for, that [no key works for the fund's issuer](https://stellar.expert/explorer/testnet/account/GADPJPEPKJUNDBT333BBO5XU2BQGKF2T3MGZMCNPLFBYNA4GR3XEAGON) any more, and that every receipt above went through.

## How it works

```mermaid
flowchart LR
    issuer["The fund<br>pays 113 new shares"] --> vault["<b>Vault</b><br>1,000,113 shares<br>for 1,000,000 vault tokens"]
    you["You"] -->|"put in shares"| vault
    vault -->|"vault tokens"| pool["Blend pool"]
    nav["Value of a share"] --> sp{{"<b>SplitProof</b><br>Do both numbers belong together?"}}
    vault -->|"shares per token"| sp
    sp -->|"yes: $1.000113"| pool
    sp -->|"no: no price"| pool
    pool -->|"dollars"| you

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    class vault,sp good
```

The vault holds the shares, so the dividend lands there. The number of vault tokens does not change, so each one stands for more shares. When you pay back your loan and leave, you take your part of all of them.

**A fund whose value moves is harder.** On December 26, 2025, TECHX, a WisdomTree fund, fell 4.75% in a day. Nothing went wrong: it paid a dividend of $1.143 on a share that was worth $23.98. For a pool, that looks the same as a crash.

| What happens | What SplitProof does |
|---|---|
| The value falls by the dividend, and the dividend arrives | [Gives the value again](https://stellar.expert/explorer/testnet/tx/34cf969792eebe62d0a507db5ba19ea795fbe49aeb06e326c8fef1df9cf5b9aa), with the new shares in it. The loan is as safe as before, and [an attempt to liquidate it fails](https://stellar.expert/explorer/testnet/tx/904ef35d6c189a4739201de2f5f9799928df019646e6bf44d5b6ab38b248a947) |
| The value falls and no dividend was announced | Gives the lower value at once, and [the pool can liquidate](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db) |
| The fall and the payment do not match | [Gives no value](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2) until they do. [Paying back](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1) still works |

[`fund_days.rs`](contracts/oracle/tests/fund_days.rs) runs this with **every dividend that 12 WisdomTree funds have paid since 2022: 184**. When the value falls first, all 184 open again at the right value, with nobody's permission. Without an announcement, all 184 falls are served at once. When the shares arrive first and the feed repeats the old value, there is no price until the new one is there: 156 open the same day and 28 the next.

Fund values come out on business days, and Blend refuses a price older than 24 hours. SplitProof does not put a new date on an old value: on a Sunday the pool lends nothing, and anyone can still pay back.

## The vault

Put shares in and get vault tokens. Use them as collateral, or send them to somebody else. Bring them back and get your part of all the shares in the vault.

- **Nobody runs it.** It has no owner, it cannot be changed, and shares only leave when somebody brings tokens back.
- **Nobody takes another person's dividend.** Coming in costs the nights that the fund has not paid yet, so coming in a minute before the payment earns nothing. When a large dividend is announced, nobody comes in until a week after its date. The vault never keeps anybody from leaving.
- **BENJI's nights need no announcement and no key.** The vault counts the shares it got, and anyone can make SplitProof take them into the price.
- **One account announces large dividends, and nothing else,** for the funds whose value falls on the day they pay. It cannot touch a share. It cannot call off a dividend after its date.
- **The issuer keeps its rules.** Only approved accounts can take shares out. If the issuer takes shares back, the price goes down at once, and if it freezes the vault, there is no price.

## How it compares

Others have seen parts of this problem. What is different here is that the pool is Blend as it is, nobody has to claim anything, and the price knows about the dividend.

| | What happens to the dividend | Where the loan is | A dividend is told apart from a crash |
|---|---|---|---|
| **SplitProof** | It stays with the borrower's shares | Any new Blend pool | Yes |
| [Lookthrough](https://github.com/Mantis322/Lookthrough) | The issuer pays through its contract and publishes a list, and each owner collects | It pays people who lent shares to a pool. It has no loans or prices | Not its job |
| [Afterhours](https://github.com/phoenix-2203/afterhours) | It stays with the borrower's shares | Its own lending contract, with a date to pay back | It never liquidates |
| [Overdose](https://github.com/EternalZaeron/overdose) | Its limits say it would go to Blend's insurance fund | Blend | No. It solves the sale of the shares when a loan goes bad |

## Stocks work the same way, and need no approval

A stock split is the same thing with larger numbers: the shares in a token and the value of a share change at different moments. On November 20, 2026, SanDisk split 8 for 1. A pool that multiplies the latest of each is wrong by a factor of eight for a while, and in our test it ends **$16,807 short**. With SplitProof it is **$0**.

Dividends of stocks do it too, a little at a time: a Costco token stands for 1.0209 shares by now. A pool that counts one share lends too little, and with SanDisk's 8 it lends $575 where SplitProof lends $4,602. [`mainnet_stock.rs`](contracts/oracle/tests/mainnet_stock.rs) shows both with the real SanDisk token and Blend's code from the main network. The issuer signs nothing. The people, their balances and the prices around them are made up or repeated there.

[docs/SPLITS.md](docs/SPLITS.md) has that story: three loans on testnet, 294 splits against six simpler rules, the 85 real splits of the 47 stocks that are on Stellar, and [a pool](https://stellar.expert/explorer/testnet/contract/CAJOBE4VPAX3XQRM43HT7M2C4DBVIQZI56JUNGJ2KS4OOP6MWIAK46SM) that lends Circle's test dollars on SanDisk stock at today's price. `npm run loan` takes a loan there.

## Use it in a Blend pool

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

`night` is what a share pays each night, with 18 decimals, and `expected` is what the guardian checked outside the network: one share per token, and its value with the decimals of the feed, here $1 with 7. The contract refuses it when it is more than 2% away. [docs/DESIGN.md](docs/DESIGN.md#choosing-the-rules) explains each rule.

## What is real, and what is a stand-in

| Real | A stand-in |
|---|---|
| Blend's own v2 contract, in both pools | The fund, tFUND. It has the same switches as BENJI: its issuer approves every holder and can take shares back |
| Circle's test dollars, bought on Stellar's own exchange | The value of a share, which the demo publishes |
| The rate that BENJI paid on December 27, 2026, and last night's payment, read from the main network | Blend's insurance fund. It keeps the count of what `gulp` sends it |
| The value and the dividend of TECHX on December 26, 2025 | The dates. A night takes seconds |
| Every transaction, on testnet | Franklin Templeton and WisdomTree have no part in this |

## Limits

- **Some issuers decide.** Without the approval of a fund like BENJI, the vault cannot hold a single share. Nobody has asked yet. The 47 stocks do not need it today, though their issuer could change that later.
- **It keeps dividends paid in new shares.** A fund that pays in dollars is out of scope.
- **Vault tokens move freely.** Somebody who is not approved can hold one or win it in a liquidation, and cannot take shares out until the issuer approves them.
- **A large dividend has to be announced,** before the fund counts its holders. When one above 0.1% was not, or it comes more than a week late, a late deposit can take a part of it, and the fall looks like a crash.
- **It trusts whoever announces** to be right and on time, and not to call off a dividend that is really coming. A wrong announcement closes the pool and the door of the vault until a week after its date.
- **A real crash while a dividend is on its way** gives no price until the dividend arrives, or for a week after its date. Nobody can start a liquidation meanwhile.
- **In the hours between the shares and the new value,** a value that is already near the new one counts. In the 184 real dividends, that is at most 0.87% too high for one of 2% or less, and 1.99% for the three larger ones.
- **It trusts the feed and its guardian.** SplitProof does not notice a wrong value when there is no dividend around. Use an account with several signers.
- It runs on testnet, with tests and no external audit.

[docs/DESIGN.md](docs/DESIGN.md#limits) has the rest.

## Tests

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
```

172 tests of the contracts. Those of the vault include random deposits, payments and withdrawals that never take from the others. Those of the oracle play the night, the dividend, the crash and the mismatch in Blend's own contract, and the whole of December with the real BENJI.

| Folder | What it is |
|---|---|
| `contracts/vault` | **The vault** |
| `contracts/oracle` | **SplitProof**, the price oracle |
| `contracts/share-registry` | Share counts for stocks that cannot answer themselves |
| `contracts/signed-feed`, `contracts/feed-router` | A feed that anyone can update with signed prices, and several feeds behind one address |
| `contracts/*-stage`, `contracts/demo-*`, `contracts/share-token` | Stand-ins and setup for the demos |
| `vendor` | Blend's v2 pool contract as deployed on Stellar |
| `web` | The page, and the commands above |
| `scripts` | Deploy everything to testnet, and open a pool |

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation, Franklin Templeton, WisdomTree, Circle, Blend, SanDisk, Robinhood, Nonco or any other company named here. "Stellar" is a trademark of the Stellar Development Foundation.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE).
