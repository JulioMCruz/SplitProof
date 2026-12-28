#![allow(dead_code)]
//! One stock token, one feed that quotes the share at $400, and a SplitProof oracle between them.

pub mod fund;

use demo_feed::{DemoFeed, DemoFeedClient};
use share_token::{ActionKind, ShareToken, ShareTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Env, Error, String, Symbol,
};
use splitproof_oracle::{
    Asset, Expected, PriceData, Rules, Source, SplitProofOracle, SplitProofOracleClient, Status,
};

pub const T0: u64 = 1_800_000_000;
pub const HOUR: u64 = 3_600;
pub const DAY: u64 = 24 * HOUR;
pub const USD: i128 = 10_000_000;
pub const UNIT: i128 = 10_000_000;
pub const ONE: i128 = splitproof_oracle::ONE;

pub struct World<'a> {
    pub e: Env,
    pub guardian: Address,
    pub token: ShareTokenClient<'a>,
    pub feed: DemoFeedClient<'a>,
    pub oracle: SplitProofOracleClient<'a>,
}

pub fn rules() -> Rules {
    Rules {
        close_before: HOUR,
        max_move_bps: 2_000,
        max_price_age: 4 * DAY,
        max_mark_age: 2 * HOUR,
        max_count_age: DAY,
        watch_for: 3 * DAY,
    }
}

/// A move of the stock itself, in percent.
pub fn moved(price: i128, percent: i128) -> i128 {
    price * (100 + percent) / 100
}

pub fn expect(multiplier: i128, price: i128) -> Expected {
    Expected { multiplier, price }
}

pub fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let guardian = Address::generate(&e);
    let token_id = e.register(
        ShareToken,
        (
            Address::generate(&e),
            String::from_str(&e, "Acme Share"),
            String::from_str(&e, "ACMEx"),
            DAY,
        ),
    );
    let feed_id = e.register(DemoFeed, (Address::generate(&e),));
    let oracle_id = e.register(SplitProofOracle, (guardian.clone(), feed_id.clone()));
    let w = World {
        token: ShareTokenClient::new(&e, &token_id),
        feed: DemoFeedClient::new(&e, &feed_id),
        oracle: SplitProofOracleClient::new(&e, &oracle_id),
        guardian,
        e,
    };
    w.share_price(400 * USD);
    w.oracle.list(
        &w.token.address,
        &w.acme(),
        &Source::Token,
        &rules(),
        &expect(ONE, 400 * USD),
    );
    w
}

impl World<'_> {
    pub fn acme(&self) -> Asset {
        Asset::Other(Symbol::new(&self.e, "ACME"))
    }

    pub fn asset(&self) -> Asset {
        Asset::Stellar(self.token.address.clone())
    }

    /// Publish the price of one share.
    pub fn share_price(&self, price: i128) {
        let symbol = demo_feed::Asset::Other(Symbol::new(&self.e, "ACME"));
        self.feed.set_price(&symbol, &price);
    }

    pub fn status(&self) -> Status {
        self.oracle.status(&self.token.address)
    }

    /// Reopen, and say what a token is worth.
    pub fn reopen(&self) -> i128 {
        self.oracle.reopen(&self.token.address).price
    }

    pub fn token_price(&self) -> Option<i128> {
        self.oracle
            .lastprice(&self.asset())
            .map(|p: PriceData| p.price)
    }

    /// The guardian lists the token again, naming what it should be worth.
    pub fn relist(&self, multiplier: i128, price: i128) -> Result<i128, Error> {
        self.oracle
            .try_list(
                &self.token.address,
                &self.acme(),
                &Source::Token,
                &rules(),
                &expect(multiplier, price),
            )
            .map(|p| p.unwrap().price)
            .map_err(|e| e.unwrap())
    }

    pub fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }

    /// Announce a split two days out, mark the price right before the listing closes, and move to the
    /// second it takes effect. The feed repeats its price until then.
    pub fn split(&self, num: u32, den: u32) -> u64 {
        let at = self.announce(num, den);
        self.at(at);
        at
    }

    /// The same, stopping at the mark.
    pub fn announce(&self, num: u32, den: u32) -> u64 {
        let at = self.e.ledger().timestamp() + 2 * DAY;
        self.token.announce(&ActionKind::Split, &num, &den, &at);
        self.at(at - HOUR - 1);
        self.repeat_price();
        self.oracle.mark(&self.token.address);
        at
    }

    /// The feed says the same again, with a new timestamp.
    pub fn repeat_price(&self) {
        let symbol = demo_feed::Asset::Other(Symbol::new(&self.e, "ACME"));
        self.share_price(self.feed.lastprice(&symbol).unwrap().price);
    }
}

/// One row of `make proof`: what happens in Blend alone, and with SplitProof.
pub fn proof(case: &str, alone: &str, with: &str) {
    std::println!("proof | {case} | {alone} | {with}");
}

/// An amount with 7 decimals as people write it, to the nearest cent: `36,784.83`.
pub fn amount(units: i128) -> std::string::String {
    let cents = (units.abs() + UNIT / 200) / (UNIT / 100);
    let (whole, mut text) = (cents / 100, std::string::String::new());
    for (index, digit) in std::format!("{whole}").chars().rev().enumerate() {
        if index > 0 && index % 3 == 0 {
            text.insert(0, ',');
        }
        text.insert(0, digit);
    }
    let sign = if units < 0 && cents > 0 { "-" } else { "" };
    std::format!("{sign}{text}.{:02}", cents % 100)
}
