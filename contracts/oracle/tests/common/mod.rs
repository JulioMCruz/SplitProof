#![allow(dead_code)]
//! One stock token, one feed that quotes the share at $400, and a Splitproof oracle between them.

use demo_feed::{DemoFeed, DemoFeedClient};
use share_token::{ActionKind, ShareToken, ShareTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Env, Error, String, Symbol,
};
use splitproof_oracle::{
    Asset, Expected, PriceData, Rules, SplitproofOracle, SplitproofOracleClient,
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
    pub oracle: SplitproofOracleClient<'a>,
}

pub fn rules() -> Rules {
    Rules {
        close_before: HOUR,
        max_move_bps: 2_000,
        max_price_age: 4 * DAY,
        max_mark_age: 2 * HOUR,
    }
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
    let oracle_id = e.register(SplitproofOracle, (guardian.clone(), feed_id.clone()));
    let w = World {
        token: ShareTokenClient::new(&e, &token_id),
        feed: DemoFeedClient::new(&e, &feed_id),
        oracle: SplitproofOracleClient::new(&e, &oracle_id),
        guardian,
        e,
    };
    w.share_price(400 * USD);
    w.oracle.list(
        &w.token.address,
        &w.acme(),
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

    /// Publish the price of one share. The plain feed answers it for the stock symbol and for the
    /// token address alike, which is how a pool is wired up without Splitproof.
    pub fn share_price(&self, price: i128) {
        let symbol = demo_feed::Asset::Other(Symbol::new(&self.e, "ACME"));
        self.feed.set_price(&symbol, &price);
        let address = demo_feed::Asset::Stellar(self.token.address.clone());
        self.feed.set_price(&address, &price);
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
    /// second it takes effect.
    pub fn split(&self, num: u32, den: u32) -> u64 {
        let at = self.e.ledger().timestamp() + 2 * DAY;
        self.token.announce(&ActionKind::Split, &num, &den, &at);
        self.at(at - HOUR - 1);
        self.oracle.mark(&self.token.address);
        self.at(at);
        at
    }
}
