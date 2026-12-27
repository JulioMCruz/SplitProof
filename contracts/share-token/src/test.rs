extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger, MuxedAddress as _};

const NOTICE: u64 = 3_600;
const T0: u64 = 1_800_000_000;
const UNIT: i128 = 10_000_000;

struct Setup<'a> {
    e: Env,
    token: ShareTokenClient<'a>,
    ana: Address,
    ben: Address,
}

fn setup<'a>() -> Setup<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let admin = Address::generate(&e);
    let id = e.register(
        ShareToken,
        (
            admin,
            String::from_str(&e, "Acme Share"),
            String::from_str(&e, "ACMEx"),
            NOTICE,
        ),
    );
    let token = ShareTokenClient::new(&e, &id);
    let ana = Address::generate(&e);
    let ben = Address::generate(&e);
    token.mint(&ana, &(100 * UNIT));
    Setup { e, token, ana, ben }
}

#[test]
fn starts_at_one_share_per_token() {
    let s = setup();
    assert_eq!(s.token.multiplier(), ONE);
    assert_eq!(s.token.shares_of(&s.ana), 100 * UNIT);
    assert_eq!(s.token.total_supply(), 100 * UNIT);
}

#[test]
fn split_changes_shares_and_never_balances() {
    let s = setup();
    let at = T0 + NOTICE;
    s.token.announce(&ActionKind::Split, &4, &1, &at);

    s.e.ledger().set_timestamp(at - 1);
    assert_eq!(s.token.multiplier(), ONE);
    assert_eq!(s.token.share_info().next_multiplier, 4 * ONE);
    assert_eq!(s.token.share_info().next_effective_at, at);

    // Nobody sends a transaction. The announced second is enough.
    s.e.ledger().set_timestamp(at);
    assert_eq!(s.token.multiplier(), 4 * ONE);
    assert_eq!(s.token.balance(&s.ana), 100 * UNIT);
    assert_eq!(s.token.shares_of(&s.ana), 400 * UNIT);
    assert_eq!(s.token.total_supply(), 100 * UNIT);
    let info = s.token.share_info();
    assert_eq!(info.next_action_id, 0);
    assert_eq!((info.action_id, info.effective_at), (1, at));
    assert_eq!(s.token.last_action().unwrap().after, 4 * ONE);
    assert!(s.token.next_action().is_none());
}

#[test]
fn actions_build_on_each_other() {
    let s = setup();
    let first = T0 + NOTICE;
    s.token
        .announce(&ActionKind::Dividend, &1008, &1000, &first);
    s.e.ledger().set_timestamp(first);
    let second = first + NOTICE;
    s.token.announce(&ActionKind::Split, &4, &1, &second);
    // The first one still counts while the second waits.
    assert_eq!(s.token.multiplier(), 1_008_000_000_000_000_000);
    s.e.ledger().set_timestamp(second);
    assert_eq!(s.token.multiplier(), 4_032_000_000_000_000_000);
    assert_eq!(s.token.share_info().action_id, 2);
}

#[test]
fn reverse_split() {
    let s = setup();
    let at = T0 + NOTICE;
    s.token.announce(&ActionKind::Split, &1, &10, &at);
    s.e.ledger().set_timestamp(at);
    assert_eq!(s.token.multiplier(), ONE / 10);
    assert_eq!(s.token.shares_of(&s.ana), 10 * UNIT);
}

#[test]
fn cancel_keeps_the_old_share_count_and_never_reuses_an_id() {
    let s = setup();
    let first = T0 + NOTICE;
    s.token.announce(&ActionKind::Split, &2, &1, &first);
    s.e.ledger().set_timestamp(first);

    let second = first + NOTICE;
    s.token.announce(&ActionKind::Split, &4, &1, &second);
    s.token.cancel();
    s.e.ledger().set_timestamp(second);
    assert_eq!(s.token.multiplier(), 2 * ONE);
    assert_eq!(s.token.share_info().action_id, 1);

    let third = s
        .token
        .announce(&ActionKind::Split, &4, &1, &(second + NOTICE));
    assert_eq!(third.id, 3);
}

#[test]
fn correct_changes_the_ratio_and_keeps_the_date() {
    let s = setup();
    assert_eq!(
        s.token.try_correct(&4, &1),
        Err(Ok(TokenError::NothingPending.into()))
    );
    let at = T0 + NOTICE;
    s.token.announce(&ActionKind::Split, &3, &1, &at);
    s.e.ledger().set_timestamp(at - 1);
    assert_eq!(
        s.token.try_correct(&1, &1),
        Err(Ok(TokenError::InvalidRatio.into()))
    );
    let fixed = s.token.correct(&4, &1);
    assert_eq!((fixed.id, fixed.effective_at), (1, at));
    assert_eq!(s.token.multiplier(), ONE);
    s.e.ledger().set_timestamp(at);
    assert_eq!(s.token.multiplier(), 4 * ONE);
    // Too late to change it.
    assert!(s.token.try_correct(&5, &1).is_err());
}

#[test]
fn announce_rejects_bad_input() {
    let s = setup();
    let at = T0 + NOTICE;
    let split = ActionKind::Split;
    for (num, den) in [(0, 1), (1, 0), (3, 3)] {
        assert_eq!(
            s.token.try_announce(&split, &num, &den, &at),
            Err(Ok(TokenError::InvalidRatio.into()))
        );
    }
    assert_eq!(
        s.token.try_announce(&split, &4, &1, &(at - 1)),
        Err(Ok(TokenError::NoticeTooShort.into()))
    );
    s.token.announce(&split, &4, &1, &at);
    assert_eq!(
        s.token.try_announce(&split, &2, &1, &(at + NOTICE)),
        Err(Ok(TokenError::ActionPending.into()))
    );
    // Once it took effect it can no longer be called off.
    s.e.ledger().set_timestamp(at);
    assert_eq!(
        s.token.try_cancel(),
        Err(Ok(TokenError::NothingPending.into()))
    );
}

#[test]
fn only_the_issuer_can_announce_correct_cancel_and_mint() {
    let s = setup();
    let at = T0 + NOTICE;
    s.token.announce(&ActionKind::Split, &4, &1, &at);
    s.e.set_auths(&[]);
    assert!(s
        .token
        .try_announce(&ActionKind::Split, &2, &1, &at)
        .is_err());
    assert!(s.token.try_cancel().is_err());
    assert!(s.token.try_correct(&2, &1).is_err());
    assert!(s.token.try_mint(&s.ana, &1).is_err());
    assert!(s.token.try_transfer(&s.ana, &s.ben, &1).is_err());
}

#[test]
fn transfers_and_allowances_use_token_units_after_a_split() {
    let s = setup();
    let spender = Address::generate(&s.e);
    let at = T0 + NOTICE;
    let until = s.e.ledger().sequence() + 100;
    s.token.approve(&s.ana, &spender, &(10 * UNIT), &until);
    s.token.announce(&ActionKind::Split, &4, &1, &at);
    s.e.ledger().set_timestamp(at);

    s.token.transfer(&s.ana, &s.ben, &(5 * UNIT));
    s.token
        .transfer_from(&spender, &s.ana, &s.ben, &(10 * UNIT));
    assert_eq!(s.token.balance(&s.ben), 15 * UNIT);
    assert_eq!(s.token.shares_of(&s.ben), 60 * UNIT);
    assert_eq!(s.token.allowance(&s.ana, &spender), 0);
    assert_eq!(
        s.token.try_transfer_from(&spender, &s.ana, &s.ben, &1),
        Err(Ok(TokenError::InsufficientAllowance.into()))
    );
}

#[test]
fn token_rules() {
    let s = setup();
    assert_eq!(
        s.token.try_transfer(&s.ana, &s.ben, &(101 * UNIT)),
        Err(Ok(TokenError::InsufficientBalance.into()))
    );
    assert_eq!(
        s.token.try_transfer(&s.ana, &s.ben, &-1),
        Err(Ok(TokenError::NegativeAmount.into()))
    );
    // Sending to yourself changes nothing.
    s.token.transfer(&s.ana, &s.ana, &(40 * UNIT));
    assert_eq!(s.token.balance(&s.ana), 100 * UNIT);
    // A muxed address credits the account behind it.
    s.token
        .transfer(&s.ana, MuxedAddress::new(&s.ben, 7u64), &UNIT);
    assert_eq!(s.token.balance(&s.ben), UNIT);
    s.token.burn(&s.ana, &(9 * UNIT));
    assert_eq!(s.token.total_supply(), 91 * UNIT);

    let now = s.e.ledger().sequence();
    s.e.ledger().set_sequence_number(now + 10);
    assert_eq!(
        s.token.try_approve(&s.ana, &s.ben, &1, &now),
        Err(Ok(TokenError::InvalidExpiration.into()))
    );
}

#[test]
fn an_allowance_expires() {
    let s = setup();
    let now = s.e.ledger().sequence();
    s.token.approve(&s.ana, &s.ben, &UNIT, &(now + 5));
    s.e.ledger().set_sequence_number(now + 6);
    assert_eq!(s.token.allowance(&s.ana, &s.ben), 0);
}
