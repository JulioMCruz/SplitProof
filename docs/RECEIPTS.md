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

A share falls 4.75%, as TECHX did, with the same healthy loan in both pools. Each borrower came with 500 shares worth $11,990.00, and this is the day until both owe nothing and have their shares and dollars back:

| 500 shares, and a loan of $10,000 | Blend alone | Blend with SplitProof |
|---|---|---|
| The fund approves | [the borrower](https://stellar.expert/explorer/testnet/tx/1e94622f21d6347a7e4900a6f4a2ecb405beb20a7c51999988380a9404968b30) and [the pool](https://stellar.expert/explorer/testnet/tx/1d08b516f2a2c198f14c444c29292e0fc70a5be309438cd5ef8b79832d016c84) | [the vault and the borrower](https://stellar.expert/explorer/testnet/tx/768f7b08095d00c54930bfbfcd7e092479d7e3c5e36659f5e8832c371fd790cf) |
| Borrow | [borrowed](https://stellar.expert/explorer/testnet/tx/194a2134790532367e1c92b9cc1bbebb752932f92f6ecc5aced09630284e3ff6) | [borrowed](https://stellar.expert/explorer/testnet/tx/786dac0a16fad286bd0e5fcee0c372d106455c1efcf5b3cca724f425ead20912), and [the dividend is announced](https://stellar.expert/explorer/testnet/tx/aec14e05441aa2fe44fe54fb0e12c23f29c07907f750ae7781d9bf85a643382f) |
| The value of a share falls | [fell](https://stellar.expert/explorer/testnet/tx/eef56a6163fca9b709de4b84cf99a7360aae248d2f4bec32ee8e71890174f34c) | the same transaction |
| Somebody tries to liquidate the loan | [**281.74 shares go up for sale**](https://stellar.expert/explorer/testnet/tx/21efb579ba9ad8474f1d166efb51bbda0ef5a21badde169583d58aa673e187db) | [**refused**, there is no price](https://stellar.expert/explorer/testnet/tx/321605e4daca3c6c3771cfea0af7cf48547dbcb3f0ab4f0849fe33e5ede635b0) |
| The dividend arrives | [paid](https://stellar.expert/explorer/testnet/tx/8bc15645757366001912eb3317cfac0dd4850f8c653be6e4d17ebbbdc31e3ecc), and [gone to the insurance fund](https://stellar.expert/explorer/testnet/tx/d19ef7aa74cfca4484fee2d1d1a4db4026a1e205b9588bd2cacea85307e8d28a) | [paid](https://stellar.expert/explorer/testnet/tx/1c1089ce0f671d895013d119742cfa8d36547c3559f824027ad396d08595d551), and [the price takes it in](https://stellar.expert/explorer/testnet/tx/c15d1b792f8520b0bc67de3c25a43f443460ba53c47e028537dfd4ebd127e7e4) |
| Somebody tries again | | [**refused**, the loan is healthy](https://stellar.expert/explorer/testnet/tx/724036f3220e6d31bfcecf78922a79d55cc98e775a707f90b0aefecf3672043d) |
| A liquidator buys | [approved](https://stellar.expert/explorer/testnet/tx/746338b8d4bf72521c112308e682a699c6a4d46629776d45274d7f68d77ed495), and [sold](https://stellar.expert/explorer/testnet/tx/ad90ae4f62126689fa31526e5f60d98f10e7731848402e13541f5070cefcd139) | |
| Pay back, and leave | [**$11,274.56** left](https://stellar.expert/explorer/testnet/tx/e83e4b3693cee2fa08e8ed1ebe2d29d8cf9d7f32ae2316c9e571ff3434c35835) | [paid back](https://stellar.expert/explorer/testnet/tx/e22be727b54180dd448434799076e5a6ef649f75325906f3cfbd65f3e9d8d6b2), and [**$11,991.49** left](https://stellar.expert/explorer/testnet/tx/e118df9b76550d392cd0145fa36df18f3c387ae8e982719ca370815ddcfcef04) |

What is left counts the shares at their value after the fall, and the dollars of the loan that were not needed to pay it back. The stage contract of this demo pays dividends to its own vaults and pools, so in Blend alone another holder of the fund sends the pool the new shares that belong to the loan's. Being approved also gives that pool 500 shares that are nobody's collateral, and they went to its insurance fund before the dividend. `npm run whole-day` repeats all of it.

### The vault alone

The same day and the same loan with the vault, and the usual price instead of SplitProof's: the value of a share, times the shares in a token of the vault. That price does not wait for the dividend. TECHX paid four days after its value fell, and Blend's sale takes about a quarter of an hour, so here the sale is over before the dividend arrives.

| What happens | With the vault alone |
|---|---|
| The borrower takes the loan | [borrowed](https://stellar.expert/explorer/testnet/tx/c2bf3fe03a6923ea80d0eda2516302aed1c51051790f9a12e205782f8674a375) |
| The fund announces its dividend, and the value of a share falls | [announced](https://stellar.expert/explorer/testnet/tx/07aaf0c5af789ded5b7d67dcac6009fe0621c73c5c595f9c2ca8485ec29a3a8f), and [fell](https://stellar.expert/explorer/testnet/tx/688d154b515b4c41e5ade0c4be3d8a0f40493a2e4e5b7bc60d935513d219e190) |
| Somebody tries to liquidate the loan | [**281.74 vault tokens go up for sale**](https://stellar.expert/explorer/testnet/tx/694680982952fc55d51501f2fbfbe7c5b96d6a83bf0a6838d086316b33c6eeb9) |
| A liquidator buys | [sold](https://stellar.expert/explorer/testnet/tx/9f6a7ccbb9f9243f638728f2204b315af7486e9accb41d746fb3343a30a5c62e) |
| The dividend arrives in the vault | [paid](https://stellar.expert/explorer/testnet/tx/d343238e3dedbe6d2e4c14a447e001d3c2aba3764461242a5fa2cf50246ed233) |
| The liquidator leaves, with its part of the dividend | [out of the vault](https://stellar.expert/explorer/testnet/tx/5afb7f3f3188f854dd590567e29e50d47b2958e565a78247e47a77d6cfb730a4) |
| Pay back, and leave | [paid back](https://stellar.expert/explorer/testnet/tx/41cb7c5a20a2e30c8e6df56d8ea893e17e21efe8990d39702cf9a42487936ea6), and [**$11,538.51** left](https://stellar.expert/explorer/testnet/tx/4101fc88d55895fd07d43cbe10da98c3f39881596c2d8983e59f76db31abdfb2) |

The borrower keeps the dividend of the shares that were not sold, and loses the rest. This run has a fund of its own, soloFUND, with BENJI's switches and an ordinary test account as its issuer: [the vault](https://stellar.expert/explorer/testnet/contract/CDDEC5CASLCSDRNUEXFQYVB7S4QHT34OK27IL4D5XPGF74G4GJSM3SAU), [the price that does not wait](https://stellar.expert/explorer/testnet/contract/CAZTZNHUCWYZXWFDDLAJUGGQYSGSCSWR6JM6GQAYAWLDTICNZDLM4EHU) and [the pool](https://stellar.expert/explorer/testnet/contract/CAGTXJNYKLUTQGAVTLTOFEKXIQCPKFTMWDQ46F6HMXW646GD54FWXWXV). `npm run vault-alone` repeats it.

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

The same fall, when there is no dividend to explain it. The first three are with SplitProof:

- **It is a real crash:** [approval](https://stellar.expert/explorer/testnet/tx/092dc0a9826694051cc691ce35d20a1c60973cd1efd9ec9d552030b61a941102), [loan](https://stellar.expert/explorer/testnet/tx/b893d123673d874e6db2dbcfcddc857f92c6215939c9a75ce8977cba0896a932), [fall](https://stellar.expert/explorer/testnet/tx/3f6f022112cdf0d6d48b94cdd76e0aeba68330067ec7a549a97a79e40912e631), [liquidation](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db). The pool can liquidate at once.
- **Only a tenth of the new shares arrives:** [approval](https://stellar.expert/explorer/testnet/tx/432b32b68b3c678e9ab60c898a95b9aab14ca4c5016c5e485736e696e8aa4f51), [loan](https://stellar.expert/explorer/testnet/tx/21268ab8bd6dc4b112542f5cb45d6971a5d94e78a986cb907f5ce0d92ca8fa28), [announcement](https://stellar.expert/explorer/testnet/tx/b206d7297addadc5ac57ebfb0157351da5c2e9c57ebc1a8d63dd21dacf9c88c0), [fall](https://stellar.expert/explorer/testnet/tx/9eaa53afcf0c3a5537f29a622ab5381c6fc1c7d7d4cab03b110fb5b9422ff1a5), [liquidation](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2), [dividend](https://stellar.expert/explorer/testnet/tx/7916d843358d3fafa50fa81c406982e1d29d5926f3babbee07e7f6b28aa2aaac), [liquidation](https://stellar.expert/explorer/testnet/tx/1923d5f7156341c188bc1d1261d3ee5877c189f2229dc1e545b513ea47079a12), [pay back](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1). There is no price, and paying back works.
- **A real crash, from the first bid to the last withdrawal:** [approval](https://stellar.expert/explorer/testnet/tx/ae136f5d1fd7916dc25386a8b9847966f791d1d022289f141c0ed35d13b964cf), [liquidator approved](https://stellar.expert/explorer/testnet/tx/81a5ca9d8b44385d391a9187f7bc29af486a680af2f63f7670c167b254341431), [loan](https://stellar.expert/explorer/testnet/tx/cce1e078ad82245a88900c8e855f64a93466b6e0223698d1f862e409442d94dc), [fall](https://stellar.expert/explorer/testnet/tx/0f09f14cd841e12e2f03f3eb2cefc2aef5f1bbf04ffa2c5a618c90dcf072d95b), [sale](https://stellar.expert/explorer/testnet/tx/859e3ffde124c42039f6500b318fbe48be8695afcb3452de3fd4d0abe19fcb4f), [liquidation](https://stellar.expert/explorer/testnet/tx/9d2737632ada39f9b268375d7b613f7dcf879d61433e7ffceaeb3ce6ba1fadf9), [shares](https://stellar.expert/explorer/testnet/tx/50f8e1f2f3eb71db8494d22d0794ce1c949abf580ff5673c3882e3fc89b2f0b2), [pay back](https://stellar.expert/explorer/testnet/tx/6a02e722009641a1bf5a3167f8f63c83d00d5f5fcb205c1245a09ba82b6dd20e), [withdraw](https://stellar.expert/explorer/testnet/tx/64ed63a1aba22fde59e7554e4865559833cb1b02d1b94e82587b1f225165c990), [lender](https://stellar.expert/explorer/testnet/tx/afacb06d861d443f171be0b2539ff1a07ada1bcbf0cdad3cdb26ea2be43fa79f). A liquidator that the fund approved paid $6,000.03 and left with shares worth $6,113.25. The borrower paid the rest and took home the shares that were left. The lender put in $10,700 and got back $10,700.04.
- **The same crash in Blend alone:** [approval](https://stellar.expert/explorer/testnet/tx/719e3bed3a9617d6d0f5609885283c8ee81e998f672ffdb971bea678e305f077), [pool approved](https://stellar.expert/explorer/testnet/tx/b63e2772248904df8431d8869bc85d70777e06bcae1de7aa9834bab6ed82c347), [loan](https://stellar.expert/explorer/testnet/tx/f95ee2d38a328028bac3a1205aae132b4e4ae26f5541c23c3f3d8c2c33e69944), [fall](https://stellar.expert/explorer/testnet/tx/73e4bb18a041937917e8e03495e417f854e55fa76b78255cb1802e5f731be40d), [liquidation](https://stellar.expert/explorer/testnet/tx/541325ac2d557004a7f8c6b3bd7b19a890166d18999c9a05fdb754d4a06de914), [liquidator approved](https://stellar.expert/explorer/testnet/tx/9d75a17931e062a2afe06fd30df1e91f225d046bbb41a95818485a6e647828fd), [sold](https://stellar.expert/explorer/testnet/tx/466b1161631c3a1233ac0f15c5ab5607ed94996b6b84c823e28d4051484bfbb2), [pay back](https://stellar.expert/explorer/testnet/tx/406e8e2add513cf92b1eb453dc25986643d0435965927c52bcae37663984b3c7), [lender](https://stellar.expert/explorer/testnet/tx/4b8e08d31859fc168c8cc6d498e96ee085e0261e2fddc17ffa7a35ded2aa3362). The lender put in $10,700 and got back $10,700.04. `npm run crash-alone` repeats it.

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
