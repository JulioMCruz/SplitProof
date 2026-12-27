//! The same corporate actions against Blend's own pool contract, as deployed on Stellar.
//!
//! Every test runs two pools with the same code, the same loan and the same feed. The only
//! difference is the oracle address: `plain` reads the stock feed directly, `guarded` reads
//! SplitProof.

mod common;

use common::*;
use demo_backstop::DemoBackstop;
use share_token::{ShareToken, ShareTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Address, Env, Error, InvokeError, String, Vec,
};

#[allow(clippy::too_many_arguments)]
mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}
use blend::{Client as Pool, Request, ReserveConfig};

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

fn reason<T, E>(result: Result<Result<T, E>, Result<Error, InvokeError>>) -> Result<T, Refused> {
    match result {
        Ok(Ok(value)) => Ok(value),
        Err(Ok(error)) if error.is_type(soroban_sdk::xdr::ScErrorType::Contract) => {
            Err(Refused::Code(error.get_code()))
        }
        _ => Err(Refused::NoPrice),
    }
}

struct Market<'a> {
    w: World<'a>,
    usd: ShareTokenClient<'a>,
    ana: Address,
    plain: Pool<'a>,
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

/// Ana has 10 tokens worth $4,000 in each pool and owes $2,000. Lenders put in $50,000.
fn market<'a>() -> Market<'a> {
    let w = world();
    let e = &w.e;
    // Blend's constructor asks its admin to sign from inside the deployment.
    e.mock_all_auths_allowing_non_root_auth();
    let usd_id = e.register(
        ShareToken,
        (
            Address::generate(e),
            String::from_str(e, "Test Dollar"),
            String::from_str(e, "tUSD"),
            0u64,
        ),
    );
    let usd = ShareTokenClient::new(e, &usd_id);
    w.feed
        .set_price(&demo_feed::Asset::Stellar(usd_id.clone()), &USD);
    let plain = pool(e, &w.feed.address, &w.token.address, &usd_id);
    let guarded = pool(e, &w.oracle.address, &w.token.address, &usd_id);

    let ana = Address::generate(e);
    let lender = Address::generate(e);
    w.token.mint(&ana, &(20 * UNIT));
    usd.mint(&lender, &(100_000 * USD));
    let m = Market {
        usd,
        ana,
        plain,
        guarded,
        w,
    };
    for pool in [&m.plain, &m.guarded] {
        m.submit(pool, &lender, SUPPLY, &m.usd.address, 50_000 * USD)
            .unwrap();
        m.submit(
            pool,
            &m.ana,
            SUPPLY_COLLATERAL,
            &m.w.token.address,
            10 * UNIT,
        )
        .unwrap();
        m.submit(pool, &m.ana, BORROW, &m.usd.address, 2_000 * USD)
            .unwrap();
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
            &self.w.e,
            Request {
                request_type,
                address: asset.clone(),
                amount,
            },
        ];
        reason(pool.try_submit(who, who, who, &requests)).map(|_| ())
    }

    fn liquidate(&self, pool: &Pool) -> Result<(), Refused> {
        let bid: Vec<Address> = vec![&self.w.e, self.usd.address.clone()];
        let lot: Vec<Address> = vec![&self.w.e, self.w.token.address.clone()];
        reason(pool.try_new_auction(&0, &self.ana, &bid, &lot, &100)).map(|_| ())
    }

    fn borrow(&self, pool: &Pool, amount: i128) -> Result<(), Refused> {
        self.submit(pool, &self.ana, BORROW, &self.usd.address, amount)
    }

    /// Time moves on, so every price in the feed is published again.
    fn publish(&self, share_price: i128) {
        self.w.share_price(share_price);
        self.w
            .feed
            .set_price(&demo_feed::Asset::Stellar(self.usd.address.clone()), &USD);
    }
}

#[test]
fn a_healthy_loan_cannot_be_liquidated_in_either_pool() {
    let m = market();
    assert_eq!(m.liquidate(&m.plain), Err(HEALTHY_LOAN));
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
}

#[test]
fn after_a_split_the_plain_pool_liquidates_a_healthy_loan() {
    let m = market();
    m.w.split(4, 1);
    m.publish(100 * USD);

    // Ana's tokens are worth exactly what they were worth yesterday.
    assert_eq!(m.liquidate(&m.plain), Ok(()));

    assert_eq!(m.liquidate(&m.guarded), Err(Refused::NoPrice));
    m.w.oracle.reopen(&m.w.token.address);
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
}

#[test]
fn what_the_plain_pool_costs_the_borrower() {
    let m = market();
    m.w.split(4, 1);
    m.publish(100 * USD);
    m.liquidate(&m.plain).unwrap();

    // Blend's auction offers the whole position at par 200 ledgers after it starts.
    let start = m.w.e.ledger().sequence() + 1;
    m.w.e.ledger().set_sequence_number(start + 200);
    let bidder = Address::generate(&m.w.e);
    m.usd.mint(&bidder, &(2_100 * USD));
    let requests = vec![
        &m.w.e,
        Request {
            request_type: FILL_LIQUIDATION,
            address: m.ana.clone(),
            amount: 100,
        },
        Request {
            request_type: REPAY,
            address: m.usd.address.clone(),
            amount: 2_100 * USD,
        },
        Request {
            request_type: WITHDRAW_COLLATERAL,
            address: m.w.token.address.clone(),
            amount: 10 * UNIT,
        },
    ];
    m.plain.submit(&bidder, &bidder, &bidder, &requests);

    // The bidder paid the $2,000 loan plus two days of interest, and got 10 tokens. They stand for
    // 40 shares at $100: $4,000 of stock.
    let paid = 2_100 * USD - m.usd.balance(&bidder);
    assert!(paid > 2_000 * USD && paid < 2_001 * USD, "{paid}");
    assert_eq!(m.w.token.balance(&bidder), 10 * UNIT);
    assert_eq!(m.w.token.shares_of(&bidder), 40 * UNIT);
    assert!(m.plain.get_positions(&m.ana).collateral.is_empty());

    // The same loan in the other pool is untouched.
    let kept = m.guarded.get_positions(&m.ana).collateral.get(0);
    assert_eq!(kept, Some(10 * UNIT));
}

#[test]
fn after_a_reverse_split_the_plain_pool_can_be_drained() {
    let m = market();
    m.w.split(1, 10);
    m.publish(4_000 * USD);

    // $4,000 of stock now backs $22,000 of debt.
    assert_eq!(m.borrow(&m.plain, 20_000 * USD), Ok(()));
    assert_eq!(m.usd.balance(&m.ana), 24_000 * USD);

    assert_eq!(m.borrow(&m.guarded, 20_000 * USD), Err(Refused::NoPrice));
    m.w.oracle.reopen(&m.w.token.address);
    assert_eq!(
        m.borrow(&m.guarded, 20_000 * USD),
        Err(NOT_ENOUGH_COLLATERAL)
    );
    // What she could borrow before, she can still borrow.
    assert_eq!(m.borrow(&m.guarded, 500 * USD), Ok(()));
}

#[test]
fn while_closed_a_borrower_can_add_collateral_and_repay() {
    let m = market();
    m.w.split(4, 1);
    let (ana, stock, usd) = (&m.ana, &m.w.token.address, &m.usd.address);
    let submit = |kind, asset, amount| m.submit(&m.guarded, ana, kind, asset, amount);
    assert_eq!(submit(BORROW, usd, USD), Err(Refused::NoPrice));
    assert_eq!(
        submit(WITHDRAW_COLLATERAL, stock, UNIT),
        Err(Refused::NoPrice)
    );
    assert_eq!(submit(REPAY, usd, 500 * USD), Ok(()));
    m.w.token.mint(ana, &UNIT);
    assert_eq!(submit(SUPPLY_COLLATERAL, stock, UNIT), Ok(()));
}

#[test]
fn a_real_crash_after_a_split_can_still_be_liquidated() {
    let m = market();
    let at = m.w.split(4, 1);
    m.publish(100 * USD);
    m.w.oracle.reopen(&m.w.token.address);
    // The stock then halves. $2,000 of collateral no longer covers a $2,000 loan.
    m.w.at(at + HOUR);
    m.publish(50 * USD);
    assert_eq!(m.liquidate(&m.guarded), Ok(()));
}

#[test]
fn after_a_small_reverse_split_a_repeated_price_does_not_liquidate() {
    let m = market();
    // Ana owes $2,600 of the $2,660 her collateral allows.
    m.borrow(&m.guarded, 600 * USD).unwrap();
    let at = m.w.split(4, 5);
    m.w.at(at + 60);
    // The share is worth $500 now and the feed still says $400.
    m.publish(400 * USD);
    assert!(m.w.oracle.try_reopen(&m.w.token.address).is_err());
    assert_eq!(m.liquidate(&m.guarded), Err(Refused::NoPrice));

    m.w.at(at + 120);
    m.publish(500 * USD);
    m.w.oracle.reopen(&m.w.token.address);
    assert_eq!(m.liquidate(&m.guarded), Err(HEALTHY_LOAN));
}
