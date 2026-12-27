//! When Splitproof serves a price, and when it does not.

mod common;

use common::*;
use share_token::ActionKind;
use soroban_sdk::{contract, contractimpl, testutils::Address as _, Address, Env, Symbol, Vec};
use splitproof_oracle::{
    Asset, OracleError, PriceData, Rules, ShareInfo, SplitproofOracle, SplitproofOracleClient,
    Status,
};

#[test]
fn quiet_days_pass_the_price_through() {
    let w = world();
    assert_eq!(w.oracle.status(&w.token.address), Status::Open);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.share_price(410 * USD);
    assert_eq!(w.token_price(), Some(410 * USD));
}

#[test]
fn a_four_for_one_split_keeps_the_value_of_a_token() {
    let w = world();
    let at = w.split(4, 1);

    // In effect, and the feed has not caught up. No price is better than a wrong one.
    assert_eq!(w.oracle.status(&w.token.address), Status::WaitingForPrice);
    assert_eq!(w.token_price(), None);

    w.at(at + 60);
    w.share_price(100 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::Ready);
    assert_eq!(w.token_price(), None);

    assert_eq!(w.oracle.reopen(&w.token.address).price, 400 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::Open);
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
    assert_eq!(w.oracle.reopen(&w.token.address).price, 400 * USD);

    let at = w.e.ledger().timestamp() + 2 * DAY;
    w.token.announce(&ActionKind::Dividend, &1008, &1000, &at);
    w.oracle.mark(&w.token.address);
    w.at(at);
    w.share_price(4_000 * USD);
    // 0.8% more shares in every token.
    assert_eq!(w.oracle.reopen(&w.token.address).price, 403_2000000);
}

#[test]
fn closes_before_the_action_and_not_earlier() {
    let w = world();
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.at(at - HOUR - 1);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.at(at - HOUR);
    assert_eq!(w.oracle.status(&w.token.address), Status::Closing);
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
    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.oracle.mark(&w.token.address);
    w.at(at - 60);
    assert_eq!(w.token_price(), None);
    w.token.cancel();
    assert_eq!(w.token_price(), Some(400 * USD));

    // The old mark does not count for the next action.
    let next = at + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &next);
    w.at(next);
    w.share_price(100 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::NoMark);
}

#[test]
fn a_feed_that_repeats_the_old_price_cannot_reopen() {
    let w = world();
    let at = w.split(4, 1);
    // A heartbeat after the split that still says $400 would make a token worth $1,600.
    w.at(at + 60);
    w.share_price(400 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::ValueMoved);
    assert_eq!(
        w.oracle.try_reopen(&w.token.address),
        Err(Ok(OracleError::NotReady.into()))
    );
    assert_eq!(w.token_price(), None);

    // Once the feed catches up, anyone can reopen.
    w.at(at + 120);
    w.share_price(101 * USD);
    assert_eq!(w.oracle.reopen(&w.token.address).price, 404 * USD);
}

#[test]
fn a_multiplier_that_does_not_match_the_market_stays_closed() {
    let w = world();
    // The token claims 78 shares per token. The stock did not move.
    let at = w.split(78, 1);
    w.at(at + 60);
    w.share_price(400 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::ValueMoved);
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
        assert_eq!(w.oracle.status(&w.token.address), expected, "{price}");
    }
}

#[test]
fn the_guardian_can_approve_a_real_crash_by_naming_the_multiplier() {
    let w = world();
    w.split(4, 1);
    // The stock really fell 40% that night.
    w.share_price(60 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::ValueMoved);
    assert_eq!(
        w.oracle.try_approve(&w.token.address, &(3 * ONE)),
        Err(Ok(OracleError::WrongMultiplier.into()))
    );
    assert_eq!(
        w.oracle.approve(&w.token.address, &(4 * ONE)).price,
        240 * USD
    );
    assert_eq!(w.token_price(), Some(240 * USD));
}

#[test]
fn the_guardian_cannot_skip_the_wait_for_a_new_price() {
    let w = world();
    w.split(4, 1);
    assert_eq!(
        w.oracle.try_approve(&w.token.address, &(4 * ONE)),
        Err(Ok(OracleError::NotReady.into()))
    );
}

#[test]
fn guardian_calls_need_the_guardian() {
    let w = world();
    let other = Address::generate(&w.e);
    w.split(4, 1);
    w.share_price(60 * USD);
    w.e.set_auths(&[]);
    assert!(w.oracle.try_approve(&w.token.address, &(4 * ONE)).is_err());
    assert!(w.oracle.try_list(&other, &w.acme(), &rules()).is_err());
    // Marking and reopening are open to everyone.
    assert_eq!(
        w.oracle.try_reopen(&w.token.address),
        Err(Ok(OracleError::NotReady.into()))
    );
}

#[test]
fn an_old_mark_does_not_count() {
    let w = world();
    let at = T0 + 6 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    w.oracle.mark(&w.token.address);
    w.at(at);
    w.share_price(100 * USD);
    assert_eq!(w.oracle.status(&w.token.address), Status::NoMark);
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
    assert_eq!(w.oracle.reopen(&w.token.address).price, 600 * USD);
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
    assert_eq!(w.oracle.status(&w.token.address), Status::NoMark);
    assert_eq!(w.token_price(), None);
}

#[test]
fn stale_missing_and_impossible_prices_are_refused() {
    let w = world();
    w.at(T0 + 4 * DAY);
    assert_eq!(w.token_price(), Some(400 * USD));
    w.at(T0 + 4 * DAY + 1);
    assert_eq!(w.oracle.status(&w.token.address), Status::NoPrice);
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
    let id = w.e.register(SplitproofOracle, (w.guardian.clone(), feed));
    let oracle = SplitproofOracleClient::new(&w.e, &id);
    oracle.list(&w.token.address, &w.acme(), &rules());

    let at = T0 + 2 * DAY;
    w.token.announce(&ActionKind::Split, &4, &1, &at);
    oracle.mark(&w.token.address);
    w.at(at + DAY);
    oracle.reopen(&w.token.address);

    assert_eq!(oracle.price(&w.asset(), &at).unwrap().price, 400 * USD);
    // $400 a share times 4 shares would say $1,600.
    assert_eq!(oracle.price(&w.asset(), &(at - 1)), None);
    let served = oracle.prices(&w.asset(), &4).unwrap();
    assert_eq!(served.len(), 2);
    assert!(served.iter().all(|p| p.price == 400 * USD));
}

#[test]
fn listing_is_checked() {
    let w = world();
    let again = w.oracle.try_list(&w.token.address, &w.acme(), &rules());
    assert_eq!(again, Err(Ok(OracleError::AlreadyListed.into())));
    let other = Address::generate(&w.e);
    for max_move_bps in [0, 10_000] {
        let bad = Rules {
            max_move_bps,
            ..rules()
        };
        assert_eq!(
            w.oracle.try_list(&other, &w.acme(), &bad),
            Err(Ok(OracleError::InvalidRules.into()))
        );
    }
    assert_eq!(
        w.oracle.try_status(&other),
        Err(Ok(OracleError::NotListed.into()))
    );
}

/// A token whose issuer changes the multiplier without announcing anything.
#[contract]
struct SneakyToken;

#[contractimpl]
impl SneakyToken {
    pub fn set(e: Env, multiplier: i128) {
        e.storage().instance().set(&0u32, &multiplier);
    }

    pub fn share_info(e: Env) -> ShareInfo {
        ShareInfo {
            multiplier: e.storage().instance().get(&0u32).unwrap_or(ONE),
            action_id: 0,
            effective_at: 0,
            next_action_id: 0,
            next_multiplier: 0,
            next_effective_at: 0,
        }
    }
}

#[test]
fn an_unannounced_change_closes_the_listing() {
    let w = world();
    let id = w.e.register(SneakyToken, ());
    w.oracle.list(&id, &w.acme(), &rules());
    let asset = Asset::Stellar(id.clone());
    assert_eq!(w.oracle.lastprice(&asset).unwrap().price, 400 * USD);
    SneakyTokenClient::new(&w.e, &id).set(&(78 * ONE));
    assert_eq!(w.oracle.status(&id), Status::Unannounced);
    assert_eq!(w.oracle.lastprice(&asset), None);
    assert!(w.oracle.try_reopen(&id).is_err());
}

#[test]
fn large_prices_do_not_overflow() {
    let w = world();
    let big = 900_000 * 10i128.pow(14);
    w.share_price(big);
    w.split(4, 1);
    w.share_price(big / 4);
    assert_eq!(w.oracle.reopen(&w.token.address).price, big);
}
