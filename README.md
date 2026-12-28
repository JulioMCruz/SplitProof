# SplitProof

**Borrow against a fund on Stellar, and keep its dividends.**

Every night, Franklin Templeton pays the dividend of BENJI, its US government money fund, in new shares on Stellar. On December 27, 2026 that was 1,021 payments and 121,124 BENJI in one minute. The rate is written in each one: [`DIVR 2026-12-27 0.011329949%`](https://stellar.expert/explorer/public/tx/2a5a62c32c8a2b3688d663199809274325fd7dcc2aa13df69c2c053efd5440d9).

**Leave those shares in a lending pool, and the dividend stops being yours.** The pool holds the shares, so the dividend goes to the pool. Blend cannot pass it on: its `gulp` function gives any extra shares [to the pool's insurance fund](https://github.com/blend-capital/blend-contracts-v2/blob/main/pool/src/pool/gulp.rs). On $1,000,000 that is $113 a night, or about $41,000 a year at that rate.

SplitProof is a vault that keeps the dividend for the borrower, and the price oracle that lets a Blend pool lend against it safely.

| The same loan, over one night | Blend alone | Blend with SplitProof |
|---|---|---|
| Shares left as collateral | 1,000,000 | 1,000,000 |
| Dollars borrowed, then paid back | $5,000 | $5,000 |
| Shares that come back | [1,000,000](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) | [**1,000,113.30**](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |
| Who got the dividend | [The insurance fund](https://stellar.expert/explorer/testnet/tx/ab35d3e7a333b909e756f59fe79935d1843d7603711b2df3951bb7a6eb1986a1) | **The borrower** |

That is one night. Over the 27 nights from December 1 to 27, at the rates BENJI really paid, the borrower keeps **2,988.38 more shares**. That number comes from a test on [a copy of Stellar's main network, with the real BENJI](#with-the-real-benji).

## How to run

**[In your browser](https://splitproof-oracle.vercel.app)**, on Stellar testnet, with no wallet and nothing to install. Press **Pay the dividend**: two loans in two real Blend pools, one night of dividends at the real rate, and both borrowers take their shares home. Every step has its receipt. Or here, with only Node 22.18 or later and no keys:

```bash
cd web
npm run night      # last night's BENJI dividend, read from Stellar's main network
npm run nights     # the same for every night of December, with a link to each payment
npm run approval   # what a fund's issuer signs, simulated on the main network with the real BENJI
npm run dividend   # the two loans above, on testnet, with their receipts
npm run fund-day   # a fund falls 4.75%: a dividend, a crash, and numbers that disagree
npm run verify     # the deployed code, the vault's shares and every balance, checked again
```

## Live on testnet

| One night at BENJI's rate | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves whoever holds its shares | [the borrower and the pool](https://stellar.expert/explorer/testnet/tx/63c67729c781c59040b8a17c5dc08b657f1c9b8e18b4aabc52179c27e6e9ed28) | [the vault](https://stellar.expert/explorer/testnet/tx/4ac64486bad37e20cee2602afcc775deb768cca4d6fa34f72a0006ef93a803d6) and the borrower |
| 1,000,000 shares go in | [into the pool](https://stellar.expert/explorer/testnet/tx/b987b39003b5b44fca40010a90ad2a1d8379052de3abf973532a5aee857b065b) | [into the vault](https://stellar.expert/explorer/testnet/tx/bd5a120e47ef163855ab1c9154d88cebaea8e7b9a7c42665a4d6aae663a406a1) |
| Borrow $5,000 | [borrowed](https://stellar.expert/explorer/testnet/tx/792616f2d284817f9cee7a3b03d99059340d332f4c92b011077670f10fcb30e6) | [borrowed](https://stellar.expert/explorer/testnet/tx/88788e21dd86b1c4b67a1a074ea6b93bdb836cc360046acc0274a757cdbac526) |
| The fund pays 113.30 new shares to each side | [paid, and gone to the insurance fund](https://stellar.expert/explorer/testnet/tx/ab35d3e7a333b909e756f59fe79935d1843d7603711b2df3951bb7a6eb1986a1) | the same transaction, and [the price takes them in](https://stellar.expert/explorer/testnet/tx/bd8e0b45584a3a96278b10a1346c64017a9d71d168598609b81394c9840c384d) |
| Pay back | [paid back](https://stellar.expert/explorer/testnet/tx/b5e61dff1db0a585e0a6871fb81c6f2f2b66d6304b35e4065e234472711ccf94) | [paid back](https://stellar.expert/explorer/testnet/tx/f8c866c047e333c139618c3d18d823801d2d5486ea26c35f8bbcde363709646d) |
| Shares that come back | [1,000,000](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) | [**1,000,113.30**](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |

The day when a share falls 4.75%, with a loan of $10,000, three times:

- **It paid a dividend:** [approval](https://stellar.expert/explorer/testnet/tx/f40a8799664adc54e58421103bc67dd12f3635e717fa0c8b7d33a1f14ed82d92), [loan](https://stellar.expert/explorer/testnet/tx/f8a354bd05c291997a5579e9f36eff53271a0ed06ecc505595f2d3ca1ce63d7a), [announcement](https://stellar.expert/explorer/testnet/tx/198690e8eb7fd7cc49d36e26cc677e53ef91e335594d98fee045e2466ee3ac21), [fall](https://stellar.expert/explorer/testnet/tx/872ad2e827595e4bce45a676fa220ddb9df02e32478a50c1e928abf0850dbe98), [liquidation](https://stellar.expert/explorer/testnet/tx/3ac9475448853f4398b9673f42007889e693e61f7d69f3e7830fde0e2fa9065f), [dividend](https://stellar.expert/explorer/testnet/tx/f7851f59db2caff2e56f7ff1474961204df73079d5cf04eabf53f0e3824ce60d), [new price](https://stellar.expert/explorer/testnet/tx/9c454aed2bfa26d723ec5143c70ff39aa1bc160743438346194525b48d3c3d68), [liquidation](https://stellar.expert/explorer/testnet/tx/bd31a9f2e3e6c8ef1a3d2dccbc7a985bc2754e11918d093c45839c0496e8703f), [pay back](https://stellar.expert/explorer/testnet/tx/66b99edc2c20dadf5d8ff3c6edb999cce8c78a4d8210d9091168c761f4234a95).
- **It really fell:** [approval](https://stellar.expert/explorer/testnet/tx/1afa103fdbd03e16dbb7b934b2af1e02eea1b9269dd13b2470a757da70593b2f), [loan](https://stellar.expert/explorer/testnet/tx/7efb2dc048d2530d8e55634e44d1c9789f0502956b76de611cdd1a6545eadc2f), [fall](https://stellar.expert/explorer/testnet/tx/de217a0cdbbdd2b33aa0e5d7d4893b16433b08df352ab418b8ead698fbf77673), [liquidation](https://stellar.expert/explorer/testnet/tx/8ed72295dac2de62632b3e7182c06ebb37bf058076b4c41e446cd20711b60fa6).
- **Only a tenth of the shares arrives:** [approval](https://stellar.expert/explorer/testnet/tx/28bd7c419c38212f09b827bc5f65f0c580fe26fe5fc062ac86e6b26d19a0af69), [loan](https://stellar.expert/explorer/testnet/tx/12959a8d1d50338842e1eae624479b727ba699452ca3f26b68a2962368a8841b), [announcement](https://stellar.expert/explorer/testnet/tx/70b26ae866656cb1df5d72c81ed2687580fd8b3bb6977df59954025a0d5bc90f), [fall](https://stellar.expert/explorer/testnet/tx/ee4042de310353b9a7cf1a0fccee175c5415e6bf384ac10f95d7db288129a898), [liquidation](https://stellar.expert/explorer/testnet/tx/cf1bf1a4c428a119aaf6d1f25e9f2200e148a0ba1d841a7e553daf74afcce503), [dividend](https://stellar.expert/explorer/testnet/tx/f3b2ad79ac1cee3b06755d8678c74eebb99673187e387ea20bbc632952693b3c), [liquidation](https://stellar.expert/explorer/testnet/tx/de23fb9472c7e6c7a266b4467e124febaa44f7f912fe5e094fe886033992b0c9), [pay back](https://stellar.expert/explorer/testnet/tx/e93b0d36af44bc9427c83e9e3cc773a7032bdf8e038676fd0cd14b7b14e972a9).

These are the contracts of that night: [the vault](https://stellar.expert/explorer/testnet/contract/CDBZBQWY4ALKMPLHC6UCXQP33RSDHKCBDGWIJTGTLZ6VUPZAX6B2VFLG), [SplitProof](https://stellar.expert/explorer/testnet/contract/CCIV2MIPOCK5UBEKQJ56CFSL626VDBPZQ7OU25YQ2WTEWNPEM4YUQYMI), [the pool that takes the vault's token](https://stellar.expert/explorer/testnet/contract/CDM4TINAKXRMQ2AIHM5NCM2SFMUFQ5AYT3W67IQB2ZIU2YOWMBS3CI3S) and [the one that takes the shares](https://stellar.expert/explorer/testnet/contract/CALPCBLXN4VVBZS67AL6DUJ6ODT37V3735YY5GNRIRPMNIHQTQWNOFTY). Every run makes its own, so nobody's demo depends on anybody else's. `npm run verify` compares their code with the code in this folder, checks that each vault holds the shares its tokens stand for, that [no key works for the fund's issuer](https://stellar.expert/explorer/testnet/account/GADPJPEPKJUNDBT333BBO5XU2BQGKF2T3MGZMCNPLFBYNA4GR3XEAGON) any more, and that every receipt above went through.

## With the real BENJI

The fund on testnet is a stand-in. So [`mainnet.rs`](contracts/oracle/tests/mainnet.rs) runs the vault, SplitProof and both pools again with the real one, on a local copy of Stellar's main network from December 28, 2026. The copy has [BENJI's own contract](https://stellar.expert/explorer/public/contract/CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A), its issuer's real switches, Circle's real USDC, and the code of an [open Blend pool](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO), byte for byte.

| With the real BENJI | Blend alone | Blend with SplitProof |
|---|---|---|
| Before its issuer approves | | BENJI itself refuses the deposit |
| The issuer's approval, simulated on the main network itself | | [It works](docs/ISSUER.md). Only the signature is missing |
| One night, 1,000,000 shares | 1,000,000 | 1,000,113.30 |
| All 27 nights from December 1 to 27, at [the real rates](contracts/oracle/tests/data/benji-nights.txt) | 1,000,000 | **1,002,988.38** |
| The issuer takes shares back | | The price falls at once |

Nobody announced anything in those 27 nights. In that copy, the borrowers, their balances and every signature are made up, also the issuer's: Franklin Templeton has approved nothing. `cargo test --test mainnet` runs it without a network, and `node web/src/snapshot.ts` compares the copy with the main network.

## Who it is for

**Whoever opens a Blend pool for a fund that pays dividends, and the holders who would borrow there.**

- **The fund is here, and it is not used.** 1,418 approved accounts hold 982 million BENJI on Stellar. Smart contracts hold none.
- **It has already been collateral.** Nonco used BENJI on Stellar to back a derivatives trade with SwapGlobal, and [kept earning on it](https://stellar.org/case-studies/nonco). That was between two companies. In a pool, today, that income is lost.
- **It is the next step Stellar names.** "A tokenized fund share posted as collateral, financed in repo", says [the review of 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review) of the Stellar Development Foundation. Stellar holds over $3 billion in real-world assets, and the Blend pools that take them hold [about $2 million](https://blog.redstone.finance/2026/08/26/from-issuance-to-markets-pricing-rwas-on-stellar/).

**What the issuer signs.** A fund like BENJI only moves between accounts its issuer approved, so the issuer has to approve the vault. That is [one transaction](https://stellar.expert/explorer/testnet/tx/4ac64486bad37e20cee2602afcc775deb768cca4d6fa34f72a0006ef93a803d6), and it is ready: `npm run approval` writes it for the real BENJI and asks Stellar's main network to simulate it. It works, it changes only that approval, and no share moves. What is missing is the signature. Nobody has asked for it yet, and Franklin Templeton has no part in this. [docs/ISSUER.md](docs/ISSUER.md) is for whoever decides at a fund: what they sign, what they keep, and what changes in how they pay.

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
| The value falls by the dividend, and the dividend arrives | [Gives the value again](https://stellar.expert/explorer/testnet/tx/9c454aed2bfa26d723ec5143c70ff39aa1bc160743438346194525b48d3c3d68), with the new shares in it. The loan is as safe as before, and [an attempt to liquidate it fails](https://stellar.expert/explorer/testnet/tx/bd31a9f2e3e6c8ef1a3d2dccbc7a985bc2754e11918d093c45839c0496e8703f) |
| The value falls and no dividend was announced | Gives the lower value at once, and [the pool can liquidate](https://stellar.expert/explorer/testnet/tx/8ed72295dac2de62632b3e7182c06ebb37bf058076b4c41e446cd20711b60fa6) |
| The fall and the payment do not match | [Gives no value](https://stellar.expert/explorer/testnet/tx/cf1bf1a4c428a119aaf6d1f25e9f2200e148a0ba1d841a7e553daf74afcce503) until they do. [Paying back](https://stellar.expert/explorer/testnet/tx/e93b0d36af44bc9427c83e9e3cc773a7032bdf8e038676fd0cd14b7b14e972a9) still works |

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

## Stocks work the same way

A stock split is the same thing with larger numbers: the shares in a token and the value of a share change at different moments. On November 20, 2026, SanDisk split 8 for 1. A pool that multiplies the latest of each is wrong by a factor of eight for a while, and in our test it ends **$16,807 short**. With SplitProof it is **$0**.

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

- **The issuer decides.** Without its approval the vault cannot hold a single share. Nobody has asked yet.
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

159 tests of the contracts. Those of the vault include random deposits, payments and withdrawals that never take from the others. Those of the oracle play the night, the dividend, the crash and the mismatch in Blend's own contract, and the whole of December with the real BENJI.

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
