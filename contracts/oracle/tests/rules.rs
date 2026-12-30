//! When SplitProof serves a price, and when it does not.

extern crate std;

mod common;

use common::*;
use share_registry::{Count, Report, ShareRegistry, ShareRegistryClient};
use share_token::ActionKind;
use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, vec, Address, Env, String, Symbol, Vec,
};
use splitproof_oracle::{
    Asset, OracleError, PriceData, Rules, ShareInfo, Source, SplitProofOracle,
    SplitProofOracleClient, Status,
};

#[test]
fn quiet_days_pass_the_price_through() {
    let w = world();
    assert_eq!(w.status(), Status::Open);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.share_price(410 * USD);
    assert_eq!(w.token_price(), Some(410 * USD));
}

#[test]
fn a_four_for_one_split_keeps_the_value_of_a_token() {
    let w = world();
    let at = w.split(4, 1);

    // In effect, and the feed has not caught up. No price is better than a wrong one.
    assert_eq!(w.status(), Status::WaitingForPrice);
    assert_eq!(w.token_price(), None);

    w.at(at + 60);
    w.share_price(100 * USD);
    assert_eq!(w.status(), Status::Ready);
    assert_eq!(w.token_price(), None);

    assert_eq!(w.reopen(), 400 * USD);
    assert_eq!(w.status(), Status::Open);
    assert_eq!(w.token_price(), Some(400 * USD));

    // And it keeps tracking the stock from there.
    w.share_price(105 * USD);
    assert_eq!(w.token_price(), Some(420 * USD));
}

#[test]
fn reverse_splits_and_dividends_work_the_same_way() {
    let w = world();
    w.split(1, 10);
    w.share_price(4_000 * USD);
    assert_eq!(w.reopen(), 400 * USD);

    let at = w.e.ledger().timestamp() + 2 * DAY;
    w.token.announce(&ActionKind::Dividend, &1008, &1000, &at);
    w.at(at - HOUR - 1);
    w.repeat_price();
    w.oracle.mark(&w.token.address);
    w.at(at);
    w.share_price(4_000 * USD);
    // 0.8% more shares in every token.
    assert_eq!(w.reopen(), 403_2000000);
}

/// Robinhood gave SPY's dividend of December 18, 2026 a notice of ten minutes. Nobody marks in time.
#[test]
fn a_dividend_with_ten_minutes_of_notice_needs_nobody_special() {
    let w = world();
    let (registry, token, id) = registry(&w);
    report(&registry, &token, (ONE, ONE, 0));
    let (source, expected) = (Source::Registry(id), expect(ONE, 400 * USD));
    w.oracle
        .list(&token, &w.acme(), &source, &rules(), &expected);

    let (paid, at) = (ONE * 1_004 / 1_000, T0 + DAY / 2);
    w.at(at - 590);
    report(&registry, &token, (ONE, paid, at));
    assert_eq!(w.oracle.status(&token), Status::Closing);
    w.at(at);
    assert_eq!(w.oracle.status(&token), Status::WaitingForPrice);
    w.share_price(402 * USD);
    assert_eq!(w.oracle.status(&token), Status::Ready);
    assert_eq!(w.oracle.reopen(&token).price, 402 * USD * 1_004 / 1_000);
}

/// Up to 2% no mark is needed. One step further, it is.
#[test]
fn only_a_small_change_does_without_a_mark() {
    for (after, status) in [(1_020, Status::Ready), (1_021, Status::NoMark)] {
        let w = world();
        let (registry, token, id) = registry(&w);
        report(&registry, &token, (ONE, ONE, 0));
        let (source, expected) = (Source::Registry(id), expect(ONE, 400 * USD));
        w.oracle
            .list(&token, &w.acme(), &source, &rules(), &expected);
        w.at(T0 + HOUR);
        w.share_price(400 * USD);
        let count = ONE * after / 1_000;
        report(&registry, &token, (count, count, T0 + HOUR / 2));
        assert_eq!(w.oracle.status(&token), status);
    }
}

#[test]
fn closes_before_the_action_and_not_earlier() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at - HOUR - 1);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.at(at - HOUR);
    assert_eq!(w.status(), Status::Closing);
    assert_eq!(w.token_price(), None);
    // A price from the last hour can already be the new one, so it cannot be marked.
    assert_eq!(
        w.oracle.try_mark(&w.token.address),
        Err(Ok(OracleError::NothingToMark.into()))
    );
}

#[test]
fn a_cancelled_action_leaves_no_trace() {
    let w = world();
    let patient = Rules {
        max_mark_age: 10 * DAY,
        ..rules()
    };
    let expected = expect(ONE, 400 * USD);
    w.oracle.list(
        &w.token.address,
        &w.acme(),
        &Source::Token,
        &patient,
        &expected,
    );
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.oracle.mark(&w.token.address);
    w.at(at - 60);
    assert_eq!(w.token_price(), None);
    w.token.cancel();
    assert_eq!(w.token_price(), Some(400 * USD));

    // The old mark does not count for the next action, however recent it is.
    let next = at + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &next);
    w.at(next);
    w.share_price(100 * USD);
    assert_eq!(w.status(), Status::NoMark);
}

#[test]
fn a_feed_that_repeats_the_old_price_cannot_reopen() {
    let w = world();
    let at = w.split(4, 1);
    // A heartbeat after the split that still says $400 would make a token worth $1,600.
    w.at(at + 60);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::ValueMoved);
    assert_eq!(
        w.oracle.try_reopen(&w.token.address),
        Err(Ok(OracleError::NotReady.into()))
    );
    assert_eq!(w.token_price(), None);

    // Once the feed catches up, anyone can reopen.
    w.at(at + 120);
    w.share_price(101 * USD);
    assert_eq!(w.reopen(), 404 * USD);
}

#[test]
fn a_multiplier_that_does_not_match_the_market_stays_closed() {
    let w = world();
    // The token claims 78 shares per token. The stock did not move.
    let at = w.split(78, 1);
    w.at(at + 60);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::ValueMoved);
    assert_eq!(w.token_price(), None);
}

#[test]
fn the_limit_is_exact() {
    for (price, expected) in [
        (120 * USD, Status::Ready),
        (120 * USD + 1, Status::ValueMoved),
        (80 * USD, Status::Ready),
        (80 * USD - 1, Status::ValueMoved),
    ] {
        let w = world();
        w.split(4, 1);
        w.share_price(price);
        assert_eq!(w.status(), expected, "{price}");
    }
}

#[test]
fn when_a_price_fits_both_share_counts_the_oracle_does_not_guess() {
    // Before a 5-for-4 split a share was $400. Now the feed says $352. Either the stock fell 12% and
    // the feed still counts old shares, or it rose 10% and the feed counts new ones.
    let w = world();
    w.split(5, 4);
    w.share_price(352 * USD);
    assert_eq!(w.status(), Status::Ambiguous);
    assert!(w.oracle.try_reopen(&w.token.address).is_err());
    assert_eq!(w.token_price(), None);
    // The guardian looks it up somewhere else.
    assert_eq!(w.relist(ONE * 5 / 4, 440 * USD), Ok(440 * USD));
}

#[test]
fn a_tighter_limit_tells_smaller_splits_apart() {
    // The new price of an unchanged stock is 1 - 4/5 = 20% below the old one.
    for (limit, expected) in [(2_000, Status::Ambiguous), (1_900, Status::Ready)] {
        let w = world();
        let rules = Rules {
            max_move_bps: limit,
            ..rules()
        };
        let (token, expected_now) = (&w.token.address, expect(ONE, 400 * USD));
        w.oracle
            .list(token, &w.acme(), &Source::Token, &rules, &expected_now);
        w.split(5, 4);
        w.share_price(320 * USD);
        assert_eq!(w.status(), expected, "{limit}");
    }
}

/// The promise this contract makes. Whatever the split, and wherever the stock went within the limit,
/// a price that still counts the old shares never reopens the listing.
#[test]
fn an_old_price_never_reopens_while_the_stock_stays_within_the_limit() {
    let ratios = [
        (50, 1),
        (20, 1),
        (10, 1),
        (8, 1),
        (4, 1),
        (3, 1),
        (2, 1),
        (3, 2),
        (4, 3),
        (5, 4),
        (6, 5),
        (11, 10),
        (21, 20),
        (20, 21),
        (9, 10),
        (4, 5),
        (2, 3),
        (1, 2),
        (1, 4),
        (1, 10),
        (1, 25),
    ];
    for (num, den) in ratios {
        let w = world();
        w.split(num, den);
        for percent in (-20..=20).step_by(5) {
            w.share_price(moved(400 * USD, percent));
            let status = w.status();
            let refused = matches!(status, Status::ValueMoved | Status::Ambiguous);
            assert!(refused, "{num}-for-{den}, {percent}%: {status:?}");
        }
        // A price that counts the new ones does, unless the stock moved too far or nobody can tell.
        for percent in (-40..=40).step_by(5) {
            w.share_price(moved(400 * USD, percent) * den as i128 / num as i128);
            let within = (-20..=20).contains(&percent);
            match w.status() {
                Status::Ready => assert!(within, "{num}-for-{den}, {percent}%"),
                Status::Ambiguous => assert!(num < 2 * den && den < 2 * num, "{num}-for-{den}"),
                status => assert_eq!(status, Status::ValueMoved),
            }
        }
    }
}

#[test]
fn a_feed_that_goes_back_to_the_old_price_is_cut_off() {
    let w = world();
    let at = w.split(4, 1);
    w.share_price(100 * USD);
    assert_eq!(w.reopen(), 400 * USD);

    // One bad update would make a token worth $1,600.
    w.at(at + HOUR);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::OldPrice);
    assert_eq!(w.token_price(), None);
    assert_eq!(w.oracle.prices(&w.asset(), &1), None);

    // The next good one brings it back. Nobody has to do anything.
    w.at(at + 2 * HOUR);
    w.share_price(101 * USD);
    assert_eq!(w.token_price(), Some(404 * USD));

    // The stock is free to move. Only the price of an old share is refused.
    for (price, value) in [(40, 160), (75, 300), (150, 600), (300, 1_200)] {
        w.share_price(price * USD);
        assert_eq!(w.token_price(), Some(value * USD));
    }
    // After three days, even that one is an ordinary price.
    w.at(at + 3 * DAY + 1);
    w.share_price(400 * USD);
    assert_eq!(w.token_price(), Some(1_600 * USD));
}

#[test]
fn a_dividend_right_after_a_split_does_not_end_the_watch() {
    let w = world();
    w.split(4, 1);
    w.share_price(100 * USD);
    w.reopen();
    let split_at = w.e.ledger().timestamp();
    // One more share for every hundred, two days later.
    let at = split_at + 2 * DAY;
    w.token.announce(&ActionKind::Split, &101, &100, &at);
    w.at(at - HOUR - 1);
    w.repeat_price();
    w.oracle.mark(&w.token.address);
    w.at(at);
    w.repeat_price();
    assert_eq!(w.reopen(), 404 * USD);

    w.at(at + HOUR);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::OldPrice);
}

#[test]
fn new_rules_do_not_end_the_watch() {
    let w = world();
    let at = w.split(4, 1);
    w.share_price(100 * USD);
    w.reopen();
    assert_eq!(w.relist(4 * ONE, 400 * USD), Ok(400 * USD));
    w.at(at + HOUR);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::OldPrice);
}

#[test]
fn a_feed_that_is_early_is_cut_off() {
    let w = world();
    let at = w.announce(4, 1);
    // The market already trades new shares, and a token still stands for one old share.
    w.at(at - HOUR - 1);
    w.share_price(101 * USD);
    assert_eq!(w.status(), Status::NewPrice);
    assert_eq!(w.token_price(), None);
    // That price cannot replace the mark.
    assert!(w.oracle.try_mark(&w.token.address).is_err());

    w.at(at);
    assert_eq!(w.status(), Status::WaitingForPrice);
    w.share_price(101 * USD);
    assert_eq!(w.reopen(), 404 * USD);
}

/// The other half of the promise: before the split, a price that already counts the new shares is
/// never served as if it counted the old ones.
#[test]
fn a_new_price_is_never_served_early_while_the_stock_stays_within_the_limit() {
    for (num, den) in [
        (8, 1),
        (2, 1),
        (3, 2),
        (4, 3),
        (5, 4),
        (11, 10),
        (4, 5),
        (1, 10),
    ] {
        let w = world();
        w.announce(num, den);
        for percent in [-19, -10, -5, 0, 5, 10, 19] {
            w.share_price(moved(400 * USD, percent) * den as i128 / num as i128);
            let status = w.status();
            let held = matches!(status, Status::NewPrice | Status::Ambiguous);
            assert!(held, "{num}-for-{den}, {percent}%: {status:?}");
            assert_eq!(w.token_price(), None);
        }
    }
}

#[test]
fn a_mark_made_too_early_does_not_hold_the_price_back() {
    let w = world();
    let at = w.e.ledger().timestamp() + 14 * DAY;
    let token = &w.token.address;
    // A stock dividend of 10%. The usual price fits both share counts.
    w.token.announce(&ActionKind::Split, &11, &10, &at);
    w.oracle.mark(token);
    assert_eq!(w.token_price(), Some(400 * USD));

    // One made in the last two hours does count, so from then on nobody can tell.
    w.at(at - 2 * HOUR);
    w.repeat_price();
    w.oracle.mark(token);
    assert_eq!(w.status(), Status::Ambiguous);
}

#[test]
fn before_a_split_the_stock_is_free_to_move() {
    let w = world();
    w.announce(4, 1);
    for price in [210, 300, 500, 900] {
        w.share_price(price * USD);
        assert_eq!(w.token_price(), Some(price * USD));
    }
    // Below $200 it is nearer to the $100 of a new share than to the $400 of an old one, even when
    // it is too far from both to be sure.
    for price in [190, 130, 70, 60] {
        w.share_price(price * USD);
        assert_eq!(w.status(), Status::NewPrice, "{price}");
        assert_eq!(w.token_price(), None);
    }
}

#[test]
fn before_a_reverse_split_it_works_the_other_way_around() {
    let w = world();
    w.announce(1, 4);
    for (price, status) in [
        (200, Status::Open),
        (790, Status::Open),
        (810, Status::NewPrice),
        (2_500, Status::NewPrice),
    ] {
        w.share_price(price * USD);
        assert_eq!(w.status(), status, "{price}");
    }
}

#[test]
fn new_rules_do_not_lose_the_mark() {
    let w = world();
    w.token
        .announce(&ActionKind::Split, &4, &1, &(T0 + 2 * DAY));
    w.oracle.mark(&w.token.address);
    assert_eq!(w.relist(ONE, 400 * USD), Ok(400 * USD));
    assert!(w.oracle.last_mark(&w.token.address).is_some());
}

#[test]
fn a_feed_that_already_quotes_the_token_never_reopens() {
    // Some feeds multiply by themselves. Before the first split nothing gives that away, and after it
    // multiplying again would make a token worth four times too much.
    let w = world();
    let at = w.split(4, 1);
    for hours in 1..48 {
        w.at(at + hours * HOUR);
        w.share_price(400 * USD);
        assert_eq!(w.status(), Status::ValueMoved);
    }
}

#[test]
fn a_wrong_share_count_costs_at_most_the_limit() {
    // The issuer says 4.5 and means 4. A 12.5% error looks like a move of the stock.
    let w = world();
    w.split(9, 2);
    w.share_price(100 * USD);
    assert_eq!(w.reopen(), 450 * USD);
    // 5 is on the edge, and 6 is refused.
    for (count, expected) in [(5, Status::ValueMoved), (6, Status::ValueMoved)] {
        let w = world();
        w.split(count, 1);
        w.share_price(100 * USD);
        assert_eq!(w.status(), expected, "{count}");
    }
}

#[test]
fn the_guardian_can_accept_a_real_crash() {
    let w = world();
    let at = w.split(4, 1);
    // The stock really fell 40% that night.
    w.share_price(60 * USD);
    assert_eq!(w.status(), Status::ValueMoved);
    let unexpected = Err(OracleError::Unexpected.into());
    assert_eq!(w.relist(3 * ONE, 240 * USD), unexpected);
    assert_eq!(w.relist(4 * ONE, 400 * USD), unexpected);
    assert_eq!(w.token_price(), None);
    assert_eq!(w.relist(4 * ONE, 241 * USD), Ok(240 * USD));
    assert_eq!(w.token_price(), Some(240 * USD));
    // The old price is still watched for, as after `reopen`.
    w.at(at + HOUR);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::OldPrice);
}

#[test]
fn the_guardian_cannot_let_an_old_price_through_by_mistake() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at);
    // No price since the split.
    let not_ready = Err(OracleError::NotReady.into());
    assert_eq!(w.relist(4 * ONE, 400 * USD), not_ready);
    // Nobody marked, and the feed repeats the old price.
    w.at(at + 60);
    w.share_price(400 * USD);
    assert_eq!(w.status(), Status::NoMark);
    let unexpected = Err(OracleError::Unexpected.into());
    assert_eq!(w.relist(4 * ONE, 400 * USD), unexpected);

    w.at(at + 120);
    w.share_price(100 * USD);
    assert_eq!(w.relist(4 * ONE, 400 * USD), Ok(400 * USD));
}

#[test]
fn a_stock_that_changes_its_symbol_can_be_listed_again() {
    let w = world();
    w.at(T0 + 30 * DAY);
    let renamed = Symbol::new(&w.e, "ACMX");
    w.feed
        .set_price(&demo_feed::Asset::Other(renamed.clone()), &(404 * USD));
    assert_eq!(w.status(), Status::NoPrice);
    w.oracle.list(
        &w.token.address,
        &Asset::Other(renamed),
        &Source::Token,
        &rules(),
        &expect(ONE, 400 * USD),
    );
    assert_eq!(w.token_price(), Some(404 * USD));
    // Still one asset in the list, next to those of the feed.
    let listed = w.oracle.assets();
    assert_eq!(listed.iter().filter(|a| *a == w.asset()).count(), 1);
}

#[test]
fn guardian_calls_need_the_guardian() {
    let w = world();
    let next = Address::generate(&w.e);
    w.split(4, 1);
    w.share_price(60 * USD);
    w.e.set_auths(&[]);
    let list = w.oracle.try_list(
        &w.token.address,
        &w.acme(),
        &Source::Token,
        &rules(),
        &expect(4 * ONE, 240 * USD),
    );
    assert!(list.is_err());
    assert!(w.oracle.try_set_guardian(&next).is_err());
    // Marking and reopening are open to everyone.
    assert_eq!(
        w.oracle.try_reopen(&w.token.address),
        Err(Ok(OracleError::NotReady.into()))
    );
}

#[test]
fn the_guardian_can_hand_over_the_role() {
    let w = world();
    let next = Address::generate(&w.e);
    w.oracle.set_guardian(&next);
    let signed: std::vec::Vec<_> = w.e.auths().into_iter().map(|(who, _)| who).collect();
    assert!(signed.contains(&w.guardian) && signed.contains(&next));
    assert_eq!(w.oracle.guardian(), next);
}

#[test]
fn the_guardian_has_to_be_close_to_the_right_value() {
    // After a 6-for-5 split a repeated old price is only 20% off.
    let w = world();
    let at = w.split(6, 5);
    w.at(at + 60);
    w.share_price(400 * USD);
    let six_fifths = ONE * 6 / 5;
    let unexpected = Err(OracleError::Unexpected.into());
    assert_eq!(w.relist(six_fifths, 400 * USD), unexpected);
    assert_eq!(w.relist(six_fifths, 470 * USD), unexpected);
}

#[test]
fn the_guardian_cannot_change_the_value_while_prices_are_served() {
    let w = world();
    let other = Symbol::new(&w.e, "BTC");
    w.feed
        .set_price(&demo_feed::Asset::Other(other.clone()), &(100_000 * USD));
    let list = |asset, rules, price| {
        w.oracle
            .try_list(
                &w.token.address,
                &asset,
                &Source::Token,
                &rules,
                &expect(ONE, price),
            )
            .map(|_| ())
            .map_err(|e| e.unwrap())
    };
    let unexpected = Err(OracleError::Unexpected.into());
    assert_eq!(
        list(Asset::Other(other), rules(), 100_000 * USD),
        unexpected
    );
    assert_eq!(w.token_price(), Some(400 * USD));

    // New rules are fine, except to get around a closing that already started.
    let later = Rules {
        close_before: 0,
        ..rules()
    };
    assert_eq!(list(w.acme(), later.clone(), 400 * USD), Ok(()));
    assert_eq!(list(w.acme(), rules(), 400 * USD), Ok(()));
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at - 60);
    assert_eq!(w.status(), Status::Closing);
    let not_ready = Err(OracleError::NotReady.into());
    assert_eq!(list(w.acme(), later, 400 * USD), not_ready);
}

#[test]
fn an_old_mark_does_not_count() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at - 2 * HOUR - 1);
    w.repeat_price();
    w.oracle.mark(&w.token.address);
    w.at(at);
    w.share_price(100 * USD);
    assert_eq!(w.status(), Status::NoMark);
    assert_eq!(w.token_price(), None);
}

#[test]
fn marking_an_old_price_late_does_not_make_it_recent() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    // Marked at the last moment, and the feed has been silent for almost two days.
    w.at(at - HOUR - 1);
    assert_eq!(w.oracle.mark(&w.token.address).priced_at, T0);
    w.at(at);
    w.share_price(100 * USD);
    assert_eq!(w.status(), Status::NoMark);
}

#[test]
fn the_latest_mark_wins() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.oracle.mark(&w.token.address);
    w.at(at - 2 * HOUR);
    w.share_price(600 * USD);
    w.oracle.mark(&w.token.address);
    assert_eq!(
        w.oracle.last_mark(&w.token.address).unwrap().price,
        600 * USD
    );
    w.at(at);
    w.share_price(150 * USD);
    assert_eq!(w.reopen(), 600 * USD);
    assert!(w.oracle.last_mark(&w.token.address).is_none());
}

#[test]
fn two_actions_in_a_row_are_not_mixed_up() {
    let w = world();
    // 4-for-1 and back again before anyone reopened. The multiplier looks untouched, and the oracle
    // still notices that something happened.
    w.split(4, 1);
    let at = w.e.ledger().timestamp() + 2 * DAY;
    w.token.announce(&ActionKind::Split, &1, &4, &at);
    w.at(at);
    w.share_price(400 * USD);
    assert_eq!(w.token.multiplier(), ONE);
    assert_eq!(w.status(), Status::NoMark);
    assert_eq!(w.token_price(), None);
}

#[test]
fn stale_missing_and_impossible_prices_are_refused() {
    let w = world();
    w.at(T0 + 4 * DAY);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.at(T0 + 4 * DAY + 1);
    assert_eq!(w.status(), Status::NoPrice);
    assert_eq!(w.token_price(), None);
    w.share_price(0);
    assert_eq!(w.token_price(), None);
    // Stamped in the future.
    w.share_price(400 * USD);
    w.at(T0);
    assert_eq!(w.token_price(), None);
}

#[test]
fn other_assets_go_straight_to_the_feed() {
    let w = world();
    let usd = Address::generate(&w.e);
    w.feed
        .set_price(&demo_feed::Asset::Stellar(usd.clone()), &USD);
    let asset = Asset::Stellar(usd);
    assert_eq!(w.oracle.lastprice(&asset).unwrap().price, USD);
    assert_eq!(w.oracle.lastprice(&w.acme()).unwrap().price, 400 * USD);
    let unknown = Asset::Other(Symbol::new(&w.e, "NOPE"));
    assert_eq!(w.oracle.lastprice(&unknown), None);
    assert_eq!(w.oracle.decimals(), 7);
    assert!(w.oracle.assets().contains(w.asset()));
}

#[test]
fn past_prices_follow_the_same_rules() {
    let w = world();
    assert_eq!(w.oracle.price(&w.asset(), &T0).unwrap().price, 400 * USD);
    let at = w.split(4, 1);
    assert_eq!(w.oracle.price(&w.asset(), &T0), None);
    assert_eq!(w.oracle.prices(&w.asset(), &1), None);
    w.share_price(100 * USD);
    w.oracle.reopen(&w.token.address);
    assert_eq!(w.oracle.price(&w.asset(), &at).unwrap().price, 400 * USD);
    assert_eq!(
        w.oracle
            .prices(&w.asset(), &1)
            .unwrap()
            .get(0)
            .unwrap()
            .price,
        400 * USD
    );
}

/// A feed that remembers. It quotes $400 before the split at `T0 + 2 days` and $100 from then on.
#[contract]
struct HistoryFeed;

#[contractimpl]
impl HistoryFeed {
    pub fn price(_e: Env, _asset: Asset, timestamp: u64) -> Option<PriceData> {
        let price = if timestamp < T0 + 2 * DAY { 400 } else { 100 } * USD;
        Some(PriceData { price, timestamp })
    }

    pub fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let mut out = Vec::new(&e);
        for i in 0..records as u64 {
            let at = e.ledger().timestamp() - i * DAY;
            out.push_back(Self::price(e.clone(), asset.clone(), at)?);
        }
        Some(out)
    }

    pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        Self::price(e.clone(), asset, e.ledger().timestamp())
    }
}

#[test]
fn prices_from_before_the_split_are_never_mixed_with_the_new_share_count() {
    let w = world();
    let feed = w.e.register(HistoryFeed, ());
    let id = w.e.register(SplitProofOracle, (w.guardian.clone(), feed));
    let oracle = SplitProofOracleClient::new(&w.e, &id);
    oracle.list(
        &w.token.address,
        &w.acme(),
        &Source::Token,
        &rules(),
        &expect(ONE, 400 * USD),
    );

    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at - HOUR - 1);
    oracle.mark(&w.token.address);
    w.at(at + DAY);
    oracle.reopen(&w.token.address);

    let checked = at + DAY;
    assert_eq!(oracle.price(&w.asset(), &checked).unwrap().price, 400 * USD);
    // $400 a share times 4 shares would say $1,600. A feed can also repeat the old price for a while
    // after the split, so nothing from before the check is served.
    assert_eq!(oracle.price(&w.asset(), &(at - 1)), None);
    assert_eq!(oracle.price(&w.asset(), &(checked - 1)), None);
    w.at(checked + DAY);
    let served = oracle.prices(&w.asset(), &4).unwrap();
    assert_eq!(served.len(), 2);
    assert!(served.iter().all(|p| p.price == 400 * USD));
}

#[test]
fn listing_is_checked() {
    let w = world();
    let other = Address::generate(&w.e);
    let bad = [
        Rules {
            max_move_bps: 0,
            ..rules()
        },
        Rules {
            max_move_bps: 10_000,
            ..rules()
        },
        Rules {
            max_price_age: 0,
            ..rules()
        },
        Rules {
            max_count_age: 0,
            ..rules()
        },
        // Every mark would be too old by the time the action takes effect.
        Rules {
            max_mark_age: HOUR,
            ..rules()
        },
    ];
    for rules in bad {
        assert_eq!(
            w.oracle.try_list(
                &w.token.address,
                &w.acme(),
                &Source::Token,
                &rules,
                &expect(ONE, 400 * USD)
            ),
            Err(Ok(OracleError::InvalidRules.into()))
        );
    }
    assert_eq!(
        w.oracle.try_status(&other),
        Err(Ok(OracleError::NotListed.into()))
    );
}

/// A token that says whatever it is told to.
#[contract]
struct SneakyToken;

#[contractimpl]
impl SneakyToken {
    pub fn set(e: Env, multiplier: i128, effective_at: u64) {
        e.storage().instance().set(&0u32, &multiplier);
        e.storage().instance().set(&1u32, &effective_at);
    }

    pub fn share_info(e: Env) -> ShareInfo {
        ShareInfo {
            multiplier: e.storage().instance().get(&0u32).unwrap_or(ONE),
            action_id: 0,
            effective_at: e.storage().instance().get(&1u32).unwrap_or(0),
            next_action_id: 0,
            next_multiplier: 0,
            next_effective_at: 0,
            checked_at: e.ledger().timestamp(),
        }
    }
}

#[test]
fn an_unannounced_change_closes_the_listing() {
    let w = world();
    let id = w.e.register(SneakyToken, ());
    let list = |multiplier| {
        let expected = expect(multiplier, 400 * USD);
        w.oracle
            .try_list(&id, &w.acme(), &Source::Token, &rules(), &expected)
    };
    assert!(list(ONE).is_ok());
    let asset = Asset::Stellar(id.clone());
    assert_eq!(w.oracle.lastprice(&asset).unwrap().price, 400 * USD);
    SneakyTokenClient::new(&w.e, &id).set(&(78 * ONE), &0);
    assert_eq!(w.oracle.status(&id), Status::Unannounced);
    assert_eq!(w.oracle.lastprice(&asset), None);
    assert!(w.oracle.try_reopen(&id).is_err());
    // 78 shares at $400 is not what the guardian expects one token to be worth.
    assert_eq!(list(78 * ONE), Err(Ok(OracleError::Unexpected.into())));
}

#[test]
fn a_token_with_a_wrong_date_is_not_listed() {
    let w = world();
    let id = w.e.register(SneakyToken, ());
    // Milliseconds where seconds belong. Every price would look older than the last action.
    SneakyTokenClient::new(&w.e, &id).set(&ONE, &(T0 * 1000));
    let expected = expect(ONE, 400 * USD);
    assert_eq!(
        w.oracle
            .try_list(&id, &w.acme(), &Source::Token, &rules(), &expected),
        Err(Ok(OracleError::NotReady.into()))
    );
}

#[test]
fn an_issuer_can_correct_the_ratio_without_opening_the_listing() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &3, &1, &at);
    w.at(at - HOUR - 1);
    w.repeat_price();
    w.oracle.mark(&w.token.address);
    w.at(at - 600);
    w.token.correct(&4, &1);
    assert_eq!(w.status(), Status::Closing);
    w.at(at + 60);
    w.share_price(100 * USD);
    assert_eq!(w.reopen(), 400 * USD);
}

#[test]
fn large_prices_do_not_overflow() {
    let w = world();
    let big = 900_000 * 10i128.pow(14);
    w.share_price(big);
    w.split(4, 1);
    w.share_price(big / 4);
    assert_eq!(w.reopen(), big);
}

/// Two reporters, both needed, for a token that cannot tell its own share count.
fn registry<'a>(w: &World<'a>) -> (ShareRegistryClient<'a>, Address, Address) {
    let reporters = vec![&w.e, Address::generate(&w.e), Address::generate(&w.e)];
    let id = w.e.register(ShareRegistry, (&reporters, 2u32));
    let issuer = Address::generate(&w.e);
    let token = w.e.register_stellar_asset_contract_v2(issuer).address();
    (ShareRegistryClient::new(&w.e, &id), token, id)
}

fn report(registry: &ShareRegistryClient, token: &Address, change: (i128, i128, u64)) {
    let e = &registry.env;
    let count = Count {
        before: change.0,
        after: change.1,
        effective_at: change.2,
        origin: String::from_str(
            e,
            "eip155:4663/erc20:0xB90A19fF0Af67f7779afF50A882A9CfF42446400",
        ),
    };
    let token = token.clone();
    for reporter in registry.reporters() {
        let (token, count) = (token.clone(), count.clone());
        registry.report(&reporter, &vec![e, Report { token, count }]);
    }
}

#[test]
fn a_classic_asset_gets_its_share_count_from_the_registry() {
    let w = world();
    let (registry, token, id) = registry(&w);
    let list = |source, multiplier, price| {
        w.oracle
            .try_list(
                &token,
                &w.acme(),
                &source,
                &rules(),
                &expect(multiplier, price),
            )
            .map(|p| p.unwrap().price)
            .map_err(|e| e.unwrap())
    };
    let from_registry = || Source::Registry(id.clone());
    // The asset cannot answer, and the registry has nothing on it yet.
    let not_ready = Err(OracleError::NotReady.into());
    assert_eq!(list(Source::Token, ONE, 400 * USD), not_ready);
    assert_eq!(list(from_registry(), ONE, 400 * USD), not_ready);

    // It already stands for 8 shares.
    report(&registry, &token, (ONE, 8 * ONE, T0 - 38 * DAY));
    let unexpected = Err(OracleError::Unexpected.into());
    assert_eq!(list(from_registry(), ONE, 400 * USD), unexpected);
    assert_eq!(list(from_registry(), 8 * ONE, 3_200 * USD), Ok(3_200 * USD));

    // And it goes through the next split like any other.
    let at = T0 + DAY / 2;
    report(&registry, &token, (8 * ONE, 16 * ONE, at));
    w.at(at - HOUR - 1);
    w.repeat_price();
    w.oracle.mark(&token);
    w.at(at);
    assert_eq!(w.oracle.status(&token), Status::WaitingForPrice);
    w.share_price(200 * USD);
    assert_eq!(w.oracle.reopen(&token).price, 3_200 * USD);
}

#[test]
fn a_share_count_nobody_confirms_is_not_used() {
    let w = world();
    let (registry, token, id) = registry(&w);
    report(&registry, &token, (ONE, ONE, 0));
    let (source, expected) = (Source::Registry(id), expect(ONE, 400 * USD));
    w.oracle
        .list(&token, &w.acme(), &source, &rules(), &expected);
    w.at(T0 + DAY);
    assert_eq!(w.oracle.status(&token), Status::Open);
    w.at(T0 + DAY + 1);
    assert_eq!(w.oracle.status(&token), Status::StaleCount);
    assert_eq!(w.oracle.lastprice(&Asset::Stellar(token.clone())), None);
    report(&registry, &token, (ONE, ONE, 0));
    assert_eq!(w.oracle.status(&token), Status::Open);
}

#[test]
fn a_split_reported_after_the_fact_needs_the_guardian() {
    let w = world();
    let (registry, token, id) = registry(&w);
    report(&registry, &token, (ONE, ONE, 0));
    let (source, expected) = (Source::Registry(id), expect(ONE, 400 * USD));
    w.oracle
        .list(&token, &w.acme(), &source, &rules(), &expected);
    w.at(T0 + HOUR);
    w.share_price(50 * USD);
    report(&registry, &token, (8 * ONE, 8 * ONE, T0 + HOUR / 2));
    assert_eq!(w.oracle.status(&token), Status::NoMark);
    let expected = expect(8 * ONE, 400 * USD);
    w.oracle
        .list(&token, &w.acme(), &source, &rules(), &expected);
    assert_eq!(w.oracle.status(&token), Status::Open);
}

/// Until somebody reports it, a split looks like a move of the stock, and its price goes through.
#[test]
fn a_split_that_nobody_reports_gives_a_wrong_price_until_the_report() {
    // 8 for 1, which reads too low, and 1 for 10, which reads too high.
    for (after, share, wrong) in [
        (8 * ONE, 50 * USD, 50 * USD),
        (ONE / 10, 4_000 * USD, 4_000 * USD),
    ] {
        let w = world();
        let (registry, token, id) = registry(&w);
        let asset = Asset::Stellar(token.clone());
        report(&registry, &token, (ONE, ONE, 0));
        let (source, expected) = (Source::Registry(id), expect(ONE, 400 * USD));
        w.oracle
            .list(&token, &w.acme(), &source, &rules(), &expected);

        w.at(T0 + HOUR);
        w.share_price(share);
        assert_eq!(w.oracle.status(&token), Status::Open);
        assert_eq!(w.oracle.lastprice(&asset).unwrap().price, wrong);

        // Once it is reported there is no price, until the guardian says what a token is worth.
        report(&registry, &token, (after, after, T0 + HOUR / 2));
        assert_eq!(w.oracle.lastprice(&asset), None);
        w.oracle.list(
            &token,
            &w.acme(),
            &source,
            &rules(),
            &expect(after, 400 * USD),
        );
        assert_eq!(w.oracle.lastprice(&asset).unwrap().price, 400 * USD);
    }
}

#[test]
fn registry_deadlines_follow_slots_not_the_previous_delivery_delay() {
    use splitproof_oracle::Schedule;
    let w = world();
    let (registry, token, id) = registry(&w);
    let confirm = || report(&registry, &token, (ONE, ONE, 0));
    confirm();
    w.oracle.list(
        &token,
        &w.acme(),
        &Source::Registry(id),
        &rules(),
        &expect(ONE, 400 * USD),
    );
    let slot = Schedule {
        period: 3600,
        offset: 1380,
        grace: 300,
    };
    for invalid in [
        Schedule {
            period: 0,
            ..slot.clone()
        },
        Schedule {
            offset: 3600,
            ..slot.clone()
        },
        Schedule {
            grace: 3600,
            ..slot.clone()
        },
        Schedule {
            period: DAY,
            ..slot.clone()
        },
    ] {
        assert!(w.oracle.try_set_schedule(&token, &Some(invalid)).is_err());
    }
    w.oracle.set_schedule(&token, &Some(slot.clone()));
    assert_eq!(w.oracle.schedule(&token), Some(slot));
    let asset = Asset::Stellar(token.clone());
    w.at(T0 + 1379);
    confirm();
    w.at(T0 + 1679);
    assert!(w.oracle.lastprice(&asset).is_some());
    w.at(T0 + 1680);
    assert_eq!(w.oracle.status(&token), Status::MissedReport);
    assert!(w.oracle.lastprice(&asset).is_none());
    assert!(w.oracle.price(&asset, &T0).is_none());
    assert!(w.oracle.prices(&asset, &1).is_none());
    confirm();
    assert_eq!(w.oracle.status(&token), Status::Open);
    w.at(T0 + 4980);
    confirm();
    w.at(T0 + 5280);
    assert_eq!(w.oracle.status(&token), Status::Open);
    w.at(T0 + 8880);
    assert_eq!(w.oracle.status(&token), Status::MissedReport);
    w.oracle.set_schedule(&token, &None);
    assert_eq!(w.oracle.status(&token), Status::Open);
}
