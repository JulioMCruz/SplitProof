//! November 20, 2026, the day SanDisk split 8 for 1, with the real trades of its token on Robinhood
//! Chain. `cd web && npm run split-day` reads the same day from that chain.
//!
//! That day the issuer paused the token's price by hand, and started it again by hand. Here SplitProof
//! goes through the same trades, with the rules of the pool that is live on testnet.

mod common;

use common::*;
use share_token::{ActionKind, ShareToken, ShareTokenClient};
use soroban_sdk::{testutils::Address as _, Address, String};
use splitproof_oracle::{Rules, Source, Status};

/// The issuer schedules the new share count, 11 hours and 44 minutes ahead.
const ANNOUNCED: u64 = 1_795_142_743; // 02:45:43 UTC
const SPLIT: u64 = 1_795_185_000; // 14:30:00, when the stock market opens
/// `OraclePaused()` and `OracleUnpaused()`, from the token on Robinhood Chain.
const PAUSED_BY_HAND: u64 = 1_795_142_715; // 02:45:15
const RESUMED_BY_HAND: u64 = 1_795_187_030; // 15:03:50

const LIVE_RULES: Rules = Rules {
    close_before: 6 * HOUR,
    max_move_bps: 2_000,
    max_price_age: DAY,
    max_mark_age: DAY,
    max_count_age: 6 * HOUR,
    watch_for: 3 * DAY,
};

/// When each trade happened, and the dollars it paid for one token.
fn trades() -> Vec<(u64, i128)> {
    include_str!("data/sndk-2026-11-20.txt")
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(|line| {
            let mut words = line.split(' ');
            let time = words.next().unwrap().parse().unwrap();
            let dollars: f64 = words.nth(1).unwrap().parse().unwrap();
            (time, (dollars * USD as f64).round() as i128)
        })
        .collect()
}

#[test]
fn the_day_sandisk_split() {
    let trades = trades();
    let mut w = world();
    let (first, price) = trades[0];
    w.at(first);
    let sndk = w.e.register(
        ShareToken,
        (
            Address::generate(&w.e),
            String::from_str(&w.e, "SanDisk"),
            String::from_str(&w.e, "SNDK"),
            HOUR,
        ),
    );
    w.token = ShareTokenClient::new(&w.e, &sndk);
    w.share_price(price);
    let listed = expect(ONE, price);
    w.oracle
        .list(&sndk, &w.acme(), &Source::Token, &LIVE_RULES, &listed);

    let (mut announced, mut marked, mut reopened) = (false, false, None);
    for (time, price) in trades {
        if !announced && time > ANNOUNCED {
            w.at(ANNOUNCED);
            w.token.announce(&ActionKind::Split, &8, &1, &SPLIT);
            announced = true;
        }
        let closes = SPLIT - LIVE_RULES.close_before;
        if !marked && time >= closes {
            w.at(closes - 1);
            w.oracle.mark(&sndk);
            w.at(closes);
            assert_eq!(w.status(), Status::Closing);
            assert_eq!(w.token_price(), None);
            w.at(SPLIT);
            assert_eq!(w.status(), Status::WaitingForPrice);
            marked = true;
        }
        w.at(time);
        // A feed that quotes one share. From the split on, a token is eight of them.
        w.share_price(if time < SPLIT { price } else { price / 8 });
        if time < closes {
            assert_eq!(w.token_price(), Some(price));
        } else if time < SPLIT {
            assert_eq!(w.token_price(), None);
        } else {
            if reopened.is_none() {
                assert_eq!(w.status(), Status::Ready);
                w.reopen();
                reopened = Some(time);
            }
            // It stays open while the token really falls, 9% in two hours.
            assert!((w.token_price().unwrap() - price).abs() <= 8);
        }
    }

    let reopened = reopened.unwrap();
    assert_eq!(reopened - SPLIT, 26);
    assert_eq!(RESUMED_BY_HAND - SPLIT, 33 * 60 + 50);
    // Closed for 6 hours, and not for more than 12.
    assert_eq!(reopened - (SPLIT - LIVE_RULES.close_before), 6 * HOUR + 26);
    assert_eq!(RESUMED_BY_HAND - PAUSED_BY_HAND, 12 * HOUR + 18 * 60 + 35);
}
