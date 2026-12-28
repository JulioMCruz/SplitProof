# For the issuer of a fund

Your holders can borrow against their shares and keep every dividend. A vault holds the shares and gives a token for them, and a Blend lending pool on Stellar takes that token as collateral. You decide who may hold your fund, so the vault needs your approval.

BENJI is the example here because its data is public. Franklin Templeton has no part in this project, and nobody has asked it for anything.

## What you would sign

One call on your fund's own contract: `set_authorized(<vault>, true)`. It moves no shares.

```bash
cd web && npm install
npm run approval -- <vault> <CODE:ISSUER>
```

This asks Stellar's main network what the call would do today, checks that it does nothing else, and writes the transaction for your team to read and sign. It never asks for a key. It also tries the way back: `set_authorized(<vault>, false)`.

## What you keep

| You can | What happens | Test | On testnet |
|---|---|---|---|
| **Choose who gets shares** | Shares leave the vault only to accounts you approve | [`the_vault_does_not_go_around_the_issuer`](../contracts/vault/src/test.rs) | An account without approval [got vault tokens](https://stellar.expert/explorer/testnet/tx/edaa91765465d0d8073e6fa8510ac13669c06b8bea79aabcfa0318e56755a530). The fund's own token refuses to give it the shares |
| **Freeze the vault** | Its shares stay in place. No price and no new loans until you approve it again | [`a_frozen_vault_has_no_price`](../contracts/oracle/tests/dividend.rs) | [Frozen](https://stellar.expert/explorer/testnet/tx/66a91c4b7dd505d88f729265715a1255f4aab4296fea4823c668920c7905f570), and there was no price. [Paying back](https://stellar.expert/explorer/testnet/tx/c5d6db619d7983f13be208e8d377c9f2f859363198e24c3b5781747262f8112c) still worked. [Approved again](https://stellar.expert/explorer/testnet/tx/75d4e4d9cace4eef3a327c60a75c2411352e4fbdd2e25cf72c8e04d21ead85f1) |
| **Take shares back** | The price of the vault's token falls at once. All its holders share the loss, because the vault holds their shares together | [`when_the_issuer_takes_benji_back_the_price_falls_at_once`](../contracts/oracle/tests/mainnet.rs) | [102 of 510 shares](https://stellar.expert/explorer/testnet/tx/3c3791cd041b22cabf008bfc79d28d9766d95629b3d92e260152b96b35207d16) taken back. A vault token went from $23.98 to $19.18 |

The last column is a run with a test fund that has the same three switches as BENJI. `npm run issuer-day` does it again in about two minutes, and `npm run issuer-day -- --check` compares the recorded one with testnet.

## What changes in how you pay

The vault is one more holder, with one difference: a normal Stellar payment cannot go to a contract. Its dividend goes through your fund's own contract, with `mint` or `transfer`.

A dividend above 0.1% also has to be announced to the vault before you count your holders. BENJI's nightly ones need no announcement.

## What your holders get

We played a whole year of BENJI's real payments, December 28, 2025 to December 27, 2026, on a copy of the main network. Somebody borrows against 1,000,000 shares and pays back at the end:

| | Shares at the end |
|---|---|
| With the vault | **1,036,784.83** |
| With the pool alone | 1,000,000 |

The test is [`every_payment_of_a_year`](../contracts/oracle/tests/mainnet.rs), and `npm run nights -- --year` reads the payments again. Whoever joins a vault that others already use pays about one night to come in.

## What is not done yet

- It runs on testnet only. There is no vault on the main network, so there is nothing to sign today.
- It has no external audit.
- The vault's tokens move freely. Somebody you have not approved can hold one, or win it when a loan goes bad. To take out the shares, they need your approval.
