# Receipts

The transactions behind the [README](../README.md), on Stellar testnet. The fund in them is a stand-in called tFUND, with the same switches as BENJI. Blend's pool contract, Circle's test dollars and every transaction are real. The runs with stocks are in [SPLITS.md](SPLITS.md#live-on-testnet).

## One night of dividends

| One night at BENJI's rate | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves whoever holds its shares | [the borrower and the pool](https://stellar.expert/explorer/testnet/tx/63c67729c781c59040b8a17c5dc08b657f1c9b8e18b4aabc52179c27e6e9ed28) | [the vault](https://stellar.expert/explorer/testnet/tx/4ac64486bad37e20cee2602afcc775deb768cca4d6fa34f72a0006ef93a803d6) and the borrower |
| 1,000,000 shares go in | [into the pool](https://stellar.expert/explorer/testnet/tx/b987b39003b5b44fca40010a90ad2a1d8379052de3abf973532a5aee857b065b) | [into the vault](https://stellar.expert/explorer/testnet/tx/bd5a120e47ef163855ab1c9154d88cebaea8e7b9a7c42665a4d6aae663a406a1) |
| Borrow $5,000 | [borrowed](https://stellar.expert/explorer/testnet/tx/792616f2d284817f9cee7a3b03d99059340d332f4c92b011077670f10fcb30e6) | [borrowed](https://stellar.expert/explorer/testnet/tx/88788e21dd86b1c4b67a1a074ea6b93bdb836cc360046acc0274a757cdbac526) |
| The fund pays 113.30 new shares to each side | [paid, and gone to the insurance fund](https://stellar.expert/explorer/testnet/tx/ab35d3e7a333b909e756f59fe79935d1843d7603711b2df3951bb7a6eb1986a1) | the same transaction, and [the price takes them in](https://stellar.expert/explorer/testnet/tx/bd8e0b45584a3a96278b10a1346c64017a9d71d168598609b81394c9840c384d) |
| Pay back | [paid back](https://stellar.expert/explorer/testnet/tx/b5e61dff1db0a585e0a6871fb81c6f2f2b66d6304b35e4065e234472711ccf94) | [paid back](https://stellar.expert/explorer/testnet/tx/f8c866c047e333c139618c3d18d823801d2d5486ea26c35f8bbcde363709646d) |
| Shares that come back | [1,000,000](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) | [**1,000,113.30**](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |

## A dividend that lowers the value

A share falls 4.75%, as TECHX did, with the same healthy loan three ways. Each borrower came with 500 shares worth $11,990.00, and this is the day until everybody owes nothing and has their shares and dollars back:

| 500 shares, and a loan of $10,000 | Blend alone | The vault alone | Blend with SplitProof |
|---|---|---|---|
| The fund approves | [the pool](https://stellar.expert/explorer/testnet/tx/97773516b142090dfc35932343cd85e79d28ef27c9261eb725690a344292a7fd), [the borrower](https://stellar.expert/explorer/testnet/tx/d49c5db623b215e11781fc0dc50f2e00dad9b5287907d09e6c373c43f1f6271a) | [the borrower](https://stellar.expert/explorer/testnet/tx/79f077ea6a6482883a4d662d296a11a4b870c28d0d1b046832875a658b5e1db4) | [the borrower](https://stellar.expert/explorer/testnet/tx/c30a4cc3417a1d049af6d77f17f214dcbf5a073b493c2c6598c608574fd35457) |
| Borrow | [borrowed](https://stellar.expert/explorer/testnet/tx/c76c330bbc5a9943bd4617f037998447cb53851c35ea81c975e05c659db4bee6) | [borrowed](https://stellar.expert/explorer/testnet/tx/13a30c8a56651c39e7d110b65248090bdf47132ff7081aa5929df1f47b6d1e4d) | [borrowed](https://stellar.expert/explorer/testnet/tx/9393e3e4d491f225ba4e7a7c8b11f056340fee6b6a8de8c8d19b0eeccd5d47a5), [the dividend is announced](https://stellar.expert/explorer/testnet/tx/4a6ad7d1bd0a394c127800963982127f4cb219a6665e4898776c3e5bd2a7322f) |
| The value of a share falls | the same transaction | the same transaction | [fell](https://stellar.expert/explorer/testnet/tx/9afa6f1c986388c14cec31a779b03113c162a0438710412c63ae2dc7b6b22e98) |
| Somebody tries to sell the loan | [**281.74 go up for sale**](https://stellar.expert/explorer/testnet/tx/18e18261bbad6e2a6e3443b3c409164a223ffdc379818d32b7e322e9b2ff2a28) | [**281.73 go up for sale**](https://stellar.expert/explorer/testnet/tx/b415f34641b2eaee97199780bb249e505703782d7aabad0424f8e1187483cf54) | [**refused**, there is no price](https://stellar.expert/explorer/testnet/tx/e2b2f018e01d67b578a4c8b7ae1679392f3c7e270119c2b9838287ee8ab5e7fe), [**refused**, the loan is healthy](https://stellar.expert/explorer/testnet/tx/526b713c1ec44212116d00b1c782812bdfb7f64e77e6341fadd46a38b1f0a0f9) |
| The dividend arrives | [paid](https://stellar.expert/explorer/testnet/tx/4b2ca569dc4ce8ac825f4a30057ce38b0ae778b910b8cdefbf09015baad284bb), [gone to the insurance fund](https://stellar.expert/explorer/testnet/tx/733ec53bd87ff47b8b80d0bb16bffea6f57015aa2f213962bb00faa9caaea03d) | the same transaction | [paid](https://stellar.expert/explorer/testnet/tx/6740f9de7e6be81f4b3bec260c63efbfba6f5431c6ae5ba722d56efe41b73ef4), [the price takes it in](https://stellar.expert/explorer/testnet/tx/4aebf49b91d0f275df378a5c6651aaf00a4188803cfddb41d8fad2a4b30ecabd) |
| A liquidator buys | [approved](https://stellar.expert/explorer/testnet/tx/739aaec6e827102d97c89ea34b728c65d4962a8cb43eda95398ca51fe83ea950), [sold](https://stellar.expert/explorer/testnet/tx/372a9688b6b6c34f4477dcdaf77ec03d99b8042e87b367419277cc050a275dac) | [approved](https://stellar.expert/explorer/testnet/tx/6869d7d97ca4851c1e811d3d713488d37a63483b40a956d5b79fa94edf776e7b), [sold](https://stellar.expert/explorer/testnet/tx/d87c5147051259e10569a9101a89b8388814bc6dbd6555be4805cae27754ab43), [out of the vault](https://stellar.expert/explorer/testnet/tx/2327a4f11e896b0fb5ed14c3f6eeec1554fb9344f20c49c9a9ea8e7099565d6f) | nothing was sold |
| Pay back, and leave | [paid back](https://stellar.expert/explorer/testnet/tx/fc31e312d9f4940c982528712e5814677bf0a84c9b1b84b296fc4374e82013d7) | [paid back](https://stellar.expert/explorer/testnet/tx/435ae2a42e4b5c619a874a40ffefc1990c2625d9c91a3e2c9f138294438aa41f), [out of the vault](https://stellar.expert/explorer/testnet/tx/ac87d3b3b1d919a12c3294750fbd938920d1d4ddab77bfa7c26a803d9d0ee689) | [paid back](https://stellar.expert/explorer/testnet/tx/26c5695b1116ede3018de4017581432510ccf9d284624e992fa4a7004a23a158), [out of the vault](https://stellar.expert/explorer/testnet/tx/a706f05b1ce3ee5ace9796aa9fb9153af00a634c809cb7d7d6a7e71b7f6011b1) |
| The borrower is left with | **$11,306.73** | **$11,571.62** | **$11,992.13** |

What is left counts the shares at their value after the fall, and the dollars of the loan that were not needed to pay it back. The stage contract of this demo pays dividends to its own vaults and pools, so in Blend alone another holder of the fund sends the pool the new shares that belong to the loan's. Being approved also gives that pool 500 shares that are nobody's collateral, and they went to its insurance fund before the dividend.

### The vault alone

The column in the middle has the same vault, and the usual price instead of SplitProof's: the value of a share, times the shares in a token of the vault. That price does not wait for the dividend. TECHX paid four days after its value fell, and Blend's sale takes about a quarter of an hour, so here the sales are over before the dividend arrives. The borrower keeps the dividend of the shares that were not sold, and loses the rest.

### A real crash

The same fall, and nobody announced a dividend. All three pools sell, and every lender is paid in full:

| 500 shares, and a loan of $10,000 | Blend alone | The vault alone | Blend with SplitProof |
|---|---|---|---|
| The fund approves | [the pool](https://stellar.expert/explorer/testnet/tx/eba1aa18f8bafbf3913aa6d2c751d7e44360987b995ffb5deb61963e81f97e4c), [the borrower](https://stellar.expert/explorer/testnet/tx/9ba59a7c3a5ba94a075945e7e39a38a6a9ba0a263de0932b140d48bff5e9ae86) | [the borrower](https://stellar.expert/explorer/testnet/tx/cf46e01d0d686efef7af20d3d25a1cbfc4eff51438fec14918ab79eb97e56c0e) | [the borrower](https://stellar.expert/explorer/testnet/tx/fa81e31048524cc06eb89831a35184a7f7e9c4d3d0f5cf6a2e5c115df4493449) |
| Borrow | [borrowed](https://stellar.expert/explorer/testnet/tx/3a874c1c7e8ce415cede631462d7fd35b7cc6d89d477fc1b541d82b5bc464ad2) | [borrowed](https://stellar.expert/explorer/testnet/tx/400f1ae9dadcd155ca72d1b7d6dae16d7833054839818fdc0d4b052238cf8df6) | [borrowed](https://stellar.expert/explorer/testnet/tx/68d76ef9322b2130144c4e10f3d3ba3b7d9ebe59e711897957abff487721c132) |
| The value of a share falls | the same transaction | the same transaction | [fell](https://stellar.expert/explorer/testnet/tx/b36805732815db62adb02b828145910b943860a638a0d46741ab13c708756da2) |
| Somebody tries to sell the loan | [**281.74 go up for sale**](https://stellar.expert/explorer/testnet/tx/19002531affc9242ab72ee02df1c4fb94bdcaf56bc86c76ecaa41e80ac99db44) | [**281.73 go up for sale**](https://stellar.expert/explorer/testnet/tx/f433dcc664def1014874e9f28e34dcf958b2f5182d61dd1e3c4ad6b71f498ada) | [**281.74 go up for sale**](https://stellar.expert/explorer/testnet/tx/12ade24477984a4e85e6502d19569d05dc3c49da84f2b88796b10625298cc1e4) |
| A liquidator buys | [approved](https://stellar.expert/explorer/testnet/tx/3c96601c59fce50c5ccb91ba2dde6d8ac792b285786f211c9d0c21999bfbee9c), [sold](https://stellar.expert/explorer/testnet/tx/52adf66c1d2f3a7d1e11b8c4ffe9f7b3746b80294aa7b1a986799a98e7cee1f7) | [approved](https://stellar.expert/explorer/testnet/tx/15dfcdfd931bab302d5c8c0505a862918f93c950d31f7947933a75b0d7f4e569), [sold](https://stellar.expert/explorer/testnet/tx/4ab06049be5bfde5a570da39c2c4a7e70de69beee039b239fadd16d4acb2aec4), [out of the vault](https://stellar.expert/explorer/testnet/tx/7f1c678585eca47eb6f56e1b51e3e208fcd30434a2ba440179797c70861278bd) | [approved](https://stellar.expert/explorer/testnet/tx/076aacfdc785f5c67eeec4338743651782418bedc2ca3768c9c60a7911ab06d9), [sold](https://stellar.expert/explorer/testnet/tx/ef585833c4ca0b5c64d8a016d611af8f97792b6ed4a059697912f45055ae97ee), [out of the vault](https://stellar.expert/explorer/testnet/tx/a554af09fc2361d285cd6eb210bf8475f98b8199110252f6e99a8d8b8fca8678) |
| Pay back, and leave | [paid back](https://stellar.expert/explorer/testnet/tx/910bfeb15311fb1fb7cea77eeae31cae5bf870c7364579fb81b39897c7df8e79) | [paid back](https://stellar.expert/explorer/testnet/tx/51b63ae425fda4682171cc25c74ea14718e1d3cf17dde473261683b96b794ade), [out of the vault](https://stellar.expert/explorer/testnet/tx/72d37aef8a5c682cadf5ff48f76fb4b07c888ef7c16aee90d56a5d82e6ca7cab) | [paid back](https://stellar.expert/explorer/testnet/tx/dffb326ae06c00a6d11314a7b06a6f6b2a3e166680788956f7338c948065459f), [out of the vault](https://stellar.expert/explorer/testnet/tx/555d0cc1f7e098eb9a2d68b31ec3b4483cafe7ca7df4437750874b43365ab6bb) |
| The lender takes everything out | [the lender leaves](https://stellar.expert/explorer/testnet/tx/69b9afa26208a5e504586e56fc912fe4559c877eb8e09019764104617a95b116) | [the lender leaves](https://stellar.expert/explorer/testnet/tx/d2b644fa458bebe571f1aadf67ca121455822f62abbf8a43b91cc0beeeab32d5) | [the lender leaves](https://stellar.expert/explorer/testnet/tx/286640332809260eb6b70115e109d1a4707e93a2c3827c9e2faa802be5f83aee) |
| The lender has | **$10,700.04** of $10,700 | **$10,700.04** of $10,700 | **$10,700.04** of $10,700 |

`npm run whole-day` repeats both days.

### The other runs

In an earlier run, the loan in Blend alone is still open, with a part of it for sale:

| 500 shares, and a loan of $10,000 | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves | [the borrower](https://stellar.expert/explorer/testnet/tx/e9f993c9326a1bbb65de2dd268b3824cab643d7667798566b3914ef647c4e6e0) and [the pool](https://stellar.expert/explorer/testnet/tx/48477650bbcd623c8e0c6e997f14db8ef9242b691e3517f58c8c6b8444868390) | [the vault and the borrower](https://stellar.expert/explorer/testnet/tx/abaead62db099469e1cae07c0459a39cbe70dbdbdc3a6240ad5895fd98feb4ae) |
| Borrow | [borrowed](https://stellar.expert/explorer/testnet/tx/08c2854e3b47d515dd2b9f8c46974858e76a056e886a076d2813fa691a4b5cd9) | [borrowed](https://stellar.expert/explorer/testnet/tx/25cb1c73625a8decb7d4e7ecd5cf377707bba1d6d1799562d2d2bbb663b46030), and [the dividend is announced](https://stellar.expert/explorer/testnet/tx/c187750c0cffbe0d7a9a3526b36623d486c04ab2dcb3e3657acf316d58c8dcad) |
| The value of a share falls | [fell](https://stellar.expert/explorer/testnet/tx/4aef53fa2dc83f7a04e56986cf60672d64174955b9187e74aee73a71497f93b8) | the same transaction |
| Somebody tries to liquidate the loan | [**it works**](https://stellar.expert/explorer/testnet/tx/dc360bec08d67ff174c81e3fbf5bdd72a3a1055fa1e9faf09e75dc07c583c272) | [**refused**, there is no price](https://stellar.expert/explorer/testnet/tx/e163edf1a054926ed57369a1cc0497e4e50722c449ac6f2cc0e2708e2b78e6d8) |
| The dividend arrives, and somebody tries again | | [paid](https://stellar.expert/explorer/testnet/tx/001b22d3478366c866acc95e708b25936eec01e16d8514cf00bf8dfc72cc3ad4), [new price](https://stellar.expert/explorer/testnet/tx/34cf969792eebe62d0a507db5ba19ea795fbe49aeb06e326c8fef1df9cf5b9aa), and [**refused**, the loan is healthy](https://stellar.expert/explorer/testnet/tx/904ef35d6c189a4739201de2f5f9799928df019646e6bf44d5b6ab38b248a947) |
| Pay back | | [paid back](https://stellar.expert/explorer/testnet/tx/07097b9f6f1384cde928b82c5b850bf5f774d82de5e27c0291f8331709885b9b) |

The same fall, when there is no dividend to explain it, with SplitProof:

- **It is a real crash:** [approval](https://stellar.expert/explorer/testnet/tx/092dc0a9826694051cc691ce35d20a1c60973cd1efd9ec9d552030b61a941102), [loan](https://stellar.expert/explorer/testnet/tx/b893d123673d874e6db2dbcfcddc857f92c6215939c9a75ce8977cba0896a932), [fall](https://stellar.expert/explorer/testnet/tx/3f6f022112cdf0d6d48b94cdd76e0aeba68330067ec7a549a97a79e40912e631), [liquidation](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db). The pool can liquidate at once.
- **Only a tenth of the new shares arrives:** [approval](https://stellar.expert/explorer/testnet/tx/432b32b68b3c678e9ab60c898a95b9aab14ca4c5016c5e485736e696e8aa4f51), [loan](https://stellar.expert/explorer/testnet/tx/21268ab8bd6dc4b112542f5cb45d6971a5d94e78a986cb907f5ce0d92ca8fa28), [announcement](https://stellar.expert/explorer/testnet/tx/b206d7297addadc5ac57ebfb0157351da5c2e9c57ebc1a8d63dd21dacf9c88c0), [fall](https://stellar.expert/explorer/testnet/tx/9eaa53afcf0c3a5537f29a622ab5381c6fc1c7d7d4cab03b110fb5b9422ff1a5), [liquidation](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2), [dividend](https://stellar.expert/explorer/testnet/tx/7916d843358d3fafa50fa81c406982e1d29d5926f3babbee07e7f6b28aa2aaac), [liquidation](https://stellar.expert/explorer/testnet/tx/1923d5f7156341c188bc1d1261d3ee5877c189f2229dc1e545b513ea47079a12), [pay back](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1). There is no price, and paying back works.
These are the contracts of that night: [the vault](https://stellar.expert/explorer/testnet/contract/CDBZBQWY4ALKMPLHC6UCXQP33RSDHKCBDGWIJTGTLZ6VUPZAX6B2VFLG), [SplitProof](https://stellar.expert/explorer/testnet/contract/CCIV2MIPOCK5UBEKQJ56CFSL626VDBPZQ7OU25YQ2WTEWNPEM4YUQYMI), [the pool that takes the vault's token](https://stellar.expert/explorer/testnet/contract/CDM4TINAKXRMQ2AIHM5NCM2SFMUFQ5AYT3W67IQB2ZIU2YOWMBS3CI3S) and [the one that takes the shares](https://stellar.expert/explorer/testnet/contract/CALPCBLXN4VVBZS67AL6DUJ6ODT37V3735YY5GNRIRPMNIHQTQWNOFTY). Every run deploys its own. After `make build`, `npm run verify` compares their code with the code in this folder. It also checks that each vault holds the shares its tokens stand for, that [no key works for the fund's issuer](https://stellar.expert/explorer/testnet/account/GADPJPEPKJUNDBT333BBO5XU2BQGKF2T3MGZMCNPLFBYNA4GR3XEAGON) any more, and that every transaction above went through.

## A real crash on the day of a dividend

The fund announces its dividend, and that day it really loses 20% more. A share goes from $23.98 to $18.27, and the dividend explains it down to $22.84. The loan is 70% of the shares, $8,393 on $11,990.

| What happens | With SplitProof |
|---|---|
| The borrower takes the loan | [borrowed](https://stellar.expert/explorer/testnet/tx/8d22ecd9aa37098b854fa2ac6845d7e72350d209ac741a12d06071944766c651) |
| The fund announces its dividend | [announced](https://stellar.expert/explorer/testnet/tx/a5bde7e8ec4ed1898e8c88a22624cc8eb585a4aa9a7ff25631ff1b3ca95698ab) |
| The value of a share falls to $18.27 | [fell](https://stellar.expert/explorer/testnet/tx/eae241a24f8e5c8b1ea59614847974e374c5fa49009a51e343e3280fc0256c7a). There is no price, so nobody can sell the loan |
| The dividend arrives | [paid](https://stellar.expert/explorer/testnet/tx/777fc848a5622b0e6070fff631aff0a33b35a5372030931f17b8206fe0ca4a2e). The two numbers still do not add up, so there is no price, and `reopen` refuses |
| The guardian says what a token of the vault is worth | [$19.19](https://stellar.expert/explorer/testnet/tx/1be3edab25690e0ab6045239f353113581dafa9224ab9d30fe10696cbc366f19) |
| Somebody puts 60% of the loan up for sale | [the auction starts](https://stellar.expert/explorer/testnet/tx/24ade958e4da5c3afe38bfe840090fed6ae6e9fc648738be9cce9366f7ab870a) |
| A liquidator buys it, and takes its shares out | [bought](https://stellar.expert/explorer/testnet/tx/b3bcec1eddbcca6e6f88eaa8079fb88d5942e7403889df6514cab62f0d714db4), and [out of the vault](https://stellar.expert/explorer/testnet/tx/e75efe0792ae0eea3306b136c4dbf395a91c6b449506596da4ae9fe7f5c35aa4) |
| The borrower pays the rest, and takes the other shares out | [paid back](https://stellar.expert/explorer/testnet/tx/b29343976a03d29c0890e2350c4c165d48e6e4b47f2fc8a133d0ce0eee3aa042), and [out of the vault](https://stellar.expert/explorer/testnet/tx/c7685b5368a22e3e0a131e2471bc5d00bf8b43bb4374db283a2a48195ee1557e) |
| The lender takes everything out of the pool | [**$10,700.03** of $10,700](https://stellar.expert/explorer/testnet/tx/04bc97230be046e382872723d28dd743b2034ab10d970733d39e2cc2932234fa) |

While there was no price, two simulations asked the network to sell the loan and to open the price. Both were refused, before the dividend and after it. A simulation has no receipt. This run has a fund of its own, fallFUND, with BENJI's switches and an ordinary test account as its issuer: [the vault](https://stellar.expert/explorer/testnet/contract/CA6LQG7DCLQOUQ6YHIOITYAEODZEDXLXDGLPIWZM2CZVOWYQTMUU5WY5), [SplitProof](https://stellar.expert/explorer/testnet/contract/CB4JBKYIVF534EBODP333CJG33KZFCPWROBNLITDIY52I5LPUIVY4O3J) and [the pool](https://stellar.expert/explorer/testnet/contract/CCSDIVKTZT4CN6LHOVT4SKISGHTJ4G7N4DBPHSXWYMXNTTISUQLFFDIB). `npm run crash-day` repeats it. When a dividend never arrives, the price comes back a week after its date, and only [the tests](../contracts/oracle/tests/dividend.rs) play that.

## The issuer steps in

A fund with BENJI's switches can still take shares back and freeze the vault. This run does both:

- It [takes back 102 of 510 shares](https://stellar.expert/explorer/testnet/tx/3c3791cd041b22cabf008bfc79d28d9766d95629b3d92e260152b96b35207d16), and the price of the vault's token falls at once.
- It [freezes the vault](https://stellar.expert/explorer/testnet/tx/66a91c4b7dd505d88f729265715a1255f4aab4296fea4823c668920c7905f570). There is no price, and the borrower [can still repay](https://stellar.expert/explorer/testnet/tx/c5d6db619d7983f13be208e8d377c9f2f859363198e24c3b5781747262f8112c).

`npm run issuer-day` repeats it. [ISSUER.md](ISSUER.md) explains what the issuer keeps.

## A year with the real BENJI, on a local copy

[`mainnet.rs`](../contracts/oracle/tests/mainnet.rs) runs the vault, SplitProof and two Blend pools on a copy of Stellar's main network from December 28, 2026. The copy holds [BENJI's own contract](https://stellar.expert/explorer/public/contract/CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A), its issuer's switches, Circle's USDC, and the code of [Fixed v2.1](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO), a Blend pool that is open there.

| 1,000,000 shares of BENJI | Blend alone | Blend with SplitProof |
|---|---|---|
| The year to December 27, 2026: [359 payments](../contracts/oracle/tests/data/benji-year.txt), with the loan open throughout | 1,000,000 come back | **1,036,784.83** come back |
| The [27 nights](../contracts/oracle/tests/data/benji-nights.txt) of December | 1,000,000 | 1,002,988.38 |
| The issuer has not approved the vault | | BENJI refuses the deposit |
| The issuer takes shares back | | The price falls at once |

None of those payments was announced, and the pool lent again after each one. The borrowers, their balances and every signature in the copy are made up, the issuer's too. Franklin Templeton has approved nothing. `cargo test --test mainnet` runs it offline, and `node web/src/snapshot.ts` compares the copy with the main network.
