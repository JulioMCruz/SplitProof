//! The same split against Blend's own pool contract, as deployed on Stellar.
//!
//! The stock is a classic Stellar asset, like the stock tokens on Stellar today, so a registry keeps
//! its share count. The numbers are those of SanDisk's 8-for-1 split of November 20, 2026.
//!
//! Every test runs two pools with the same code, the same loan, the same feed and the same registry.
//! Both multiply the price of a share by the shares in a token. `careful` always uses the latest of
//! each. `guarded` reads SplitProof.

extern crate std;

mod common;

use common::*;
use demo_backstop::DemoBackstop;
use demo_feed::{DemoFeed, DemoFeedClient};
use demo_multiply::DemoMultiply;
use share_registry::{Count, Report, ShareRegistry, ShareRegistryClient};
use share_token::{ShareToken, ShareTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, Error, InvokeError, String, Symbol, Vec,
};
use splitproof_oracle::{Asset, Source, SplitProofOracle, SplitProofOracleClient};

#[allow(clippy::too_many_arguments)]
mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}
use blend::{Client as Pool, Request, ReserveConfig};

/// What a share cost when the market closed on November 19, and when it opened on the 20th.
const BEFORE: i128 = 75_516 * USD / 100;
const AFTER: i128 = 8_991 * USD / 100;
/// 10 tokens are worth $7,551.60, and Ana borrows $4,000 against them.
const TOKENS: i128 = 10 * UNIT;
const LOAN: i128 = 4_000 * USD;

const SUPPLY: u32 = 0;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
const FILL_LIQUIDATION: u32 = 6;

/// Why Blend said no.
#[derive(Debug, Eq, PartialEq)]
enum Refused {
    /// The oracle gave no price, so the pool stopped.
    NoPrice,
    /// One of Blend's own error codes.
    Code(u32),
}
/// The loan has enough collateral.
const HEALTHY_LOAN: Refused = Refused::Code(1211);
/// The loan would not have enough collateral.
const NOT_ENOUGH_COLLATERAL: Refused = Refused::Code(1205);

type Answer<T, E> = Result<Result<T, E>, Result<Error, InvokeError>>;

fn reason<T, E>(result: Answer<T, E>, has_price: bool) -> Result<T, Refused> {
    match result {
        Ok(Ok(value)) => Ok(value),
        Err(Ok(error)) if error.is_type(soroban_sdk::xdr::ScErrorType::Contract) => {
            Err(Refused::Code(error.get_code()))
        }
        // Blend stops without a code of its own when its oracle answers `None`.
        _ if !has_price => Err(Refused::NoPrice),
        _ => panic!("the pool stopped, and its oracle has a price"),
    }
}

struct Market<'a> {
    e: Env,
    stock: Address,
    usd: ShareTokenClient<'a>,
    feed: DemoFeedClient<'a>,
    registry: ShareRegistryClient<'a>,
    oracle: SplitProofOracleClient<'a>,
    ana: Address,
    careful: Pool<'a>,
    guarded: Pool<'a>,
}

fn reserve(index: u32, c_factor: u32, l_factor: u32) -> ReserveConfig {
    ReserveConfig {
        index,
        decimals: 7,
        c_factor,
        l_factor,
        util: 5000000,
        max_util: 9500000,
        r_base: 1000,
        r_one: 500000,
        r_two: 1000000,
        r_three: 5000000,
        reactivity: 0,
        supply_cap: i64::MAX as i128,
        enabled: true,
    }
}

fn pool<'a>(e: &Env, oracle: &Address, stock: &Address, usd: &Address) -> Pool<'a> {
    let backstop = e.register(DemoBackstop, ());
    let id = e.register(
        blend::WASM,
        (
            Address::generate(e),
            String::from_str(e, "Demo"),
            oracle,
            1000000u32,
            4u32,
            0i128,
            backstop,
            Address::generate(e),
        ),
    );
    let pool = Pool::new(e, &id);
    // Stock as collateral at 70%, dollars to borrow.
    for (index, asset, c, l) in [(0, stock, 7000000, 0), (1, usd, 0, 9500000)] {
        pool.queue_set_reserve(asset, &reserve(index, c, l));
        pool.set_reserve(asset);
    }
    pool.set_status(&0);
    pool
}

/// Ana put 10 tokens in each pool and owes $4,000 to each. Lenders put in $50,000.
fn market<'a>() -> Market<'a> {
    let e = Env::default();
    // Blend's constructor asks its admin to sign from inside the deployment.
    e.mock_all_auths_allowing_non_root_auth();
    e.ledger().set_timestamp(T0);
    let stock = e
        .register_stellar_asset_contract_v2(Address::generate(&e))
        .address();
    let dollar = String::from_str(&e, "Test Dollar");
    let usd = e.register(ShareToken, (Address::generate(&e), &dollar, &dollar, 0u64));
    let feed = e.register(DemoFeed, (Address::generate(&e),));
    let reporters = vec![&e, Address::generate(&e)];
    let registry = e.register(ShareRegistry, (reporters, 1u32));
    let guardian = Address::generate(&e);
    let oracle = e.register(SplitProofOracle, (guardian, &feed));
    let share = demo_feed::Asset::Other(Symbol::new(&e, "SNDK"));
    let multiply = e.register(DemoMultiply, (&feed, &registry, &stock, &share, 0u32));

    let m = Market {
        careful: pool(&e, &multiply, &stock, &usd),
        guarded: pool(&e, &oracle, &stock, &usd),
        usd: ShareTokenClient::new(&e, &usd),
        feed: DemoFeedClient::new(&e, &feed),
        registry: ShareRegistryClient::new(&e, &registry),
        oracle: SplitProofOracleClient::new(&e, &oracle),
        ana: Address::generate(&e),
        stock,
        e,
    };
    m.publish(BEFORE);
    m.report(ONE, ONE, 0);
    m.oracle.list(
        &m.stock,
        &Asset::Other(Symbol::new(&m.e, "SNDK")),
        &Source::Registry(registry),
        &rules(),
        &expect(ONE, BEFORE),
    );

    let lender = Address::generate(&m.e);
    m.usd.mint(&lender, &(100_000 * USD));
    m.give_stock(&m.ana, 2 * TOKENS);
    for pool in [&m.careful, &m.guarded] {
        for (who, kind, asset, amount) in [
            (&lender, SUPPLY, &m.usd.address, 50_000 * USD),
            (&m.ana, SUPPLY_COLLATERAL, &m.stock, TOKENS),
            (&m.ana, BORROW, &m.usd.address, LOAN),
        ] {
            m.submit(pool, who, kind, asset, amount).unwrap();
        }
    }
    m
}

impl Market<'_> {
    fn submit(
        &self,
        pool: &Pool,
        who: &Address,
        request_type: u32,
        asset: &Address,
        amount: i128,
    ) -> Result<(), Refused> {
        let requests = vec![
            &self.e,
            Request {
                request_type,
                address: asset.clone(),
                amount,
            },
        ];
        let answer = pool.try_submit(who, who, who, &requests);
        reason(answer, self.has_price(pool)).map(|_| ())
    }

    fn liquidate(&self, pool: &Pool) -> Result<(), Refused> {
        let bid: Vec<Address> = vec![&self.e, self.usd.address.clone()];
        let lot: Vec<Address> = vec![&self.e, self.stock.clone()];
        let answer = pool.try_new_auction(&0, &self.ana, &bid, &lot, &100);
        reason(answer, self.has_price(pool)).map(|_| ())
    }

    fn borrow(&self, pool: &Pool, amount: i128) -> Result<(), Refused> {
        self.submit(pool, &self.ana, BORROW, &self.usd.address, amount)
    }

    /// The careful pool always has one.
    fn has_price(&self, pool: &Pool) -> bool {
        pool.address != self.guarded.address || self.value().is_some()
    }

    /// What SplitProof says a token is worth.
    fn value(&self) -> Option<i128> {
        let asset = Asset::Stellar(self.stock.clone());
        self.oracle.lastprice(&asset).map(|p| p.price)
    }

    fn collateral(&self, pool: &Pool) -> i128 {
        let positions = pool.get_positions(&self.ana);
        positions.collateral.get(0).unwrap_or(0)
    }

    /// The dollars that are gone if Ana does not pay back: what she owes, less what her shares are
    /// worth after the split.
    fn short(&self, pool: &Pool) -> i128 {
        let owed = pool.get_positions(&self.ana).liabilities.get(1).unwrap();
        let rate = pool.get_reserve(&self.usd.address).data.d_rate;
        let worth = self.collateral(pool) * 8 * AFTER / UNIT;
        (owed * rate / 1_000_000_000_000 - worth).max(0)
    }

    fn give_stock(&self, to: &Address, amount: i128) {
        StellarAssetClient::new(&self.e, &self.stock).mint(to, &amount);
    }

    /// The feed publishes the price of one share, and repeats the price of a dollar.
    fn publish(&self, share_price: i128) {
        let share = demo_feed::Asset::Other(Symbol::new(&self.e, "SNDK"));
        let dollar = demo_feed::Asset::Stellar(self.usd.address.clone());
        self.feed.set_price(&share, &share_price);
        self.feed.set_price(&dollar, &USD);
    }

    fn report(&self, before: i128, after: i128, effective_at: u64) {
        let count = Count {
            before,
            after,
            effective_at,
            origin: String::from_str(&self.e, "test"),
        };
        let token = self.stock.clone();
        let reporter = self.registry.reporters().get_unchecked(0);
        let reports = vec![&self.e, Report { token, count }];
        self.registry.report(&reporter, &reports);
    }

    fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }

    /// The split is announced half a day ahead and marked right away. Returns when it takes effect.
    fn announce(&self, num: i128, den: i128) -> u64 {
        let at = T0 + DAY / 2;
        self.report(ONE, ONE * num / den, at);
        self.at(at - 90 * 60);
        self.publish(BEFORE);
        self.oracle.mark(&self.stock);
        at
    }

    /// Announced, in effect, and with the new price published.
    fn split(&self) -> u64 {
        let at = self.announce(8, 1);
        self.at(at);
        self.publish(AFTER);
        at
    }
}

#[test]
fn a_healthy_loan_cannot_be_liquidated_in_either_pool() {
    let m = market();
    assert_eq!(m.liquidate(&m.careful), Err(HEALTHY_LOAN));
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
}

/// The market trades the new shares before the token takes the split in.
#[test]
fn when_the_price_changes_first_a_careful_pool_liquidates_a_healthy_loan() {
    let m = market();
    let at = m.announce(8, 1);
    m.at(at - 80 * 60);
    m.publish(AFTER);

    assert_eq!(m.liquidate(&m.careful), Ok(()));
    assert_eq!(m.liquidate(&m.guarded), Err(Refused::NoPrice));

    m.at(at);
    m.publish(AFTER);
    assert_eq!(m.oracle.reopen(&m.stock).price, 8 * AFTER);
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
    assert_eq!(m.collateral(&m.guarded), TOKENS);
}

#[test]
fn what_that_costs_the_borrower() {
    let m = market();
    let at = m.announce(8, 1);
    m.at(at - 80 * 60);
    m.publish(AFTER);
    m.liquidate(&m.careful).unwrap();

    // Blend's auction offers the whole position at par 200 ledgers after it starts.
    let start = m.e.ledger().sequence() + 1;
    m.e.ledger().set_sequence_number(start + 200);
    let bidder = Address::generate(&m.e);
    m.usd.mint(&bidder, &(4_100 * USD));
    let requests = vec![
        &m.e,
        Request {
            request_type: FILL_LIQUIDATION,
            address: m.ana.clone(),
            amount: 100,
        },
        Request {
            request_type: REPAY,
            address: m.usd.address.clone(),
            amount: 4_100 * USD,
        },
        Request {
            request_type: WITHDRAW_COLLATERAL,
            address: m.stock.clone(),
            amount: TOKENS,
        },
    ];
    m.careful.submit(&bidder, &bidder, &bidder, &requests);

    // The bidder paid the $4,000 loan plus interest, and got 80 shares worth $7,192.80.
    let paid = 4_100 * USD - m.usd.balance(&bidder);
    assert!(paid > LOAN && paid < LOAN + USD, "{paid}");
    assert_eq!(TokenClient::new(&m.e, &m.stock).balance(&bidder), TOKENS);
    assert_eq!(TOKENS / UNIT * 8 * AFTER, 71_928 * USD / 10);
    assert_eq!(m.collateral(&m.careful), 0);

    // The same loan in the other pool is untouched.
    assert_eq!(m.collateral(&m.guarded), TOKENS);
}

/// The token takes the split in, and the feed repeats the old price with a new timestamp.
#[test]
fn when_the_share_count_changes_first_a_careful_pool_lends_too_much() {
    let m = market();
    let at = m.announce(8, 1);
    m.at(at);
    m.publish(BEFORE);

    // 80 shares at the price of 10: $60,412.80.
    assert_eq!(m.borrow(&m.careful, 20_000 * USD), Ok(()));
    assert_eq!(m.borrow(&m.guarded, 20_000 * USD), Err(Refused::NoPrice));
    assert!(m.oracle.try_reopen(&m.stock).is_err());

    // The right price comes, and $7,192.80 of stock backs $24,000 of debt in the careful pool.
    m.publish(AFTER);
    m.oracle.reopen(&m.stock);
    let refused = Err(NOT_ENOUGH_COLLATERAL);
    assert_eq!(m.borrow(&m.careful, USD), refused);
    assert_eq!(m.borrow(&m.guarded, 20_000 * USD), refused);
    // What she could borrow before, she can still borrow.
    assert_eq!(m.borrow(&m.guarded, 500 * USD), Ok(()));
    let short = [&m.careful, &m.guarded].map(|pool| m.short(pool));
    // $24,000 and half a day of interest, against $7,192.80.
    assert_eq!(short, [168_072_443_836, 0]);
    let [alone, with] = short.map(|short| std::format!("the pool ends ${} short", amount(short)));
    proof("SanDisk splits 8 for 1", &alone, &with);
}

#[test]
fn while_closed_a_borrower_can_add_collateral_and_repay() {
    let m = market();
    let at = m.announce(8, 1);
    m.at(at);
    let (ana, usd) = (&m.ana, &m.usd.address);
    let submit = |kind, asset, amount| m.submit(&m.guarded, ana, kind, asset, amount);
    assert_eq!(submit(BORROW, usd, USD), Err(Refused::NoPrice));
    assert_eq!(
        submit(WITHDRAW_COLLATERAL, &m.stock, UNIT),
        Err(Refused::NoPrice)
    );
    assert_eq!(submit(REPAY, usd, 500 * USD), Ok(()));
    m.give_stock(ana, UNIT);
    assert_eq!(submit(SUPPLY_COLLATERAL, &m.stock, UNIT), Ok(()));
}

#[test]
fn a_real_crash_after_a_split_can_still_be_liquidated() {
    let m = market();
    let at = m.split();
    m.oracle.reopen(&m.stock);
    // The stock then halves. $3,596.40 of collateral no longer covers a $4,000 loan.
    m.at(at + HOUR);
    m.publish(AFTER / 2);
    assert_eq!(m.liquidate(&m.guarded), Ok(()));
}

#[test]
fn a_feed_that_goes_back_to_the_old_price_lends_nothing() {
    let m = market();
    let at = m.split();
    m.oracle.reopen(&m.stock);
    m.at(at + HOUR);
    m.publish(BEFORE);
    assert_eq!(m.borrow(&m.careful, 20_000 * USD), Ok(()));
    assert_eq!(m.borrow(&m.guarded, 20_000 * USD), Err(Refused::NoPrice));
}

#[test]
fn a_repeated_old_price_does_not_liquidate_after_a_reverse_split() {
    let m = market();
    let at = m.announce(1, 10);
    m.at(at);
    // The share is worth $7,551.60 now and the feed still says $755.16.
    m.publish(BEFORE);
    assert_eq!(m.liquidate(&m.careful), Ok(()));
    assert!(m.oracle.try_reopen(&m.stock).is_err());
    assert_eq!(m.liquidate(&m.guarded), Err(Refused::NoPrice));

    m.publish(10 * BEFORE);
    m.oracle.reopen(&m.stock);
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
}

/// A controlled delay, not a network latency measurement. Two local Blend pools have
/// the same loan. The source changes at t=0 but neither pool sees the new count yet.
#[test]
fn late_report_timeline() {
    for delay in [None, Some(120u64)] {
        let m = market();
        let at = T0 + HOUR;
        m.at(at);
        m.publish(AFTER);
        assert_eq!(m.value(), Some(AFTER));
        for pool in [&m.careful, &m.guarded] {
            assert_eq!(m.borrow(pool, 100 * USD), Err(NOT_ENOUGH_COLLATERAL));
        }

        m.at(at + 120);
        if let Some(lag) = delay {
            assert_eq!(m.e.ledger().timestamp() - at, lag);
            m.report(8 * ONE, 8 * ONE, at);
            assert_eq!(m.value(), None);
            assert_eq!(m.borrow(&m.careful, 100 * USD), Ok(()));
            assert_eq!(m.borrow(&m.guarded, 100 * USD), Err(Refused::NoPrice));
            m.at(at + 180);
            m.oracle.list(
                &m.stock,
                &Asset::Other(Symbol::new(&m.e, "SNDK")),
                &Source::Registry(m.registry.address.clone()),
                &rules(),
                &expect(8 * ONE, 8 * AFTER),
            );
            assert_eq!(m.value(), Some(8 * AFTER));
            for pool in [&m.careful, &m.guarded] {
                assert_eq!(m.borrow(pool, 100 * USD), Ok(()));
            }
            std::println!(
                "late | +0s both undervalue | +120s plain lends, guarded pauses | +180s both lend"
            );
        } else {
            for offset in [120, 180] {
                m.at(at + offset);
                assert_eq!(m.value(), Some(AFTER));
                for pool in [&m.careful, &m.guarded] {
                    assert_eq!(m.borrow(pool, 100 * USD), Err(NOT_ENOUGH_COLLATERAL));
                }
            }
            std::println!("absent | +0s +120s +180s both undervalue and refuse");
        }
    }
}
