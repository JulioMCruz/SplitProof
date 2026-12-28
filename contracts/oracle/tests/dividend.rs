//! A fund that pays its dividends in new shares, inside Blend's own pool contract as deployed on
//! Stellar.
//!
//! The nights are BENJI's: 0.011329949% on December 27, 2026. The large dividend is the one TECHX
//! paid on December 26, 2025: $1.143 on a share worth $23.98, which was worth $22.84 that evening.

extern crate std;

mod common;

use common::{fund::*, *};
use demo_backstop::DemoBackstop;
use share_token::{ShareToken, ShareTokenClient};
use soroban_sdk::{testutils::Address as _, vec, Address, String, Symbol, Vec};
use splitproof_oracle::{Asset, Source, Status};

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
/// Blend's own words for "the loan has enough collateral".
const HEALTHY_LOAN: u32 = 1211;
/// Blend stops without a code of its own when its oracle has no price.
const NO_PRICE: u32 = 0;

const MILLION: i128 = 1_000_000 * UNIT;
const BEFORE: i128 = 2_398 * USD / 100;
const AFTER: i128 = 2_284 * USD / 100;
const AMOUNT: i128 = 1_143 * USD / 1_000;
/// 500 shares are worth $11,990. At 90% they carry a loan of $10,000, and after a fall of 4.75% they
/// do not.
const SHARES: i128 = 500 * UNIT;
const LOAN: i128 = 10_000 * USD;
/// Blend only lets a bidder take as much of the loan as it needs to be healthy again, in percent.
const PART: u32 = 60;

struct Market<'a> {
    f: Fund<'a>,
    usd: ShareTokenClient<'a>,
    lender: Address,
}

fn market<'a>(shares: i128, value: i128) -> Market<'a> {
    let f = fund(shares, value);
    let dollar = String::from_str(&f.e, "Test Dollar");
    let args = (Address::generate(&f.e), &dollar, &dollar, 0u64);
    let usd = f.e.register(ShareToken, args);
    let m = Market {
        usd: ShareTokenClient::new(&f.e, &usd),
        lender: Address::generate(&f.e),
        f,
    };
    m.usd.mint(&m.lender, &(10 * MILLION));
    m.publish(value);
    m
}

impl<'a> Market<'a> {
    /// A pool that lends dollars at 90% of the value of `collateral`.
    fn pool(&self, oracle: &Address, collateral: &Address) -> Pool<'a> {
        let e = &self.f.e;
        let args = (
            Address::generate(e),
            String::from_str(e, "Demo"),
            oracle,
            1_000_000u32,
            4u32,
            0i128,
            e.register(DemoBackstop, ()),
            Address::generate(e),
        );
        let pool = Pool::new(e, &e.register(blend::WASM, args));
        let usd = &self.usd.address;
        for (index, asset, c_factor, l_factor) in
            [(0, collateral, 9_000_000, 0), (1, usd, 0, 9_500_000)]
        {
            let config = ReserveConfig {
                index,
                decimals: 7,
                c_factor,
                l_factor,
                util: 5_000_000,
                max_util: 9_500_000,
                r_base: 1_000,
                r_one: 500_000,
                r_two: 1_000_000,
                r_three: 5_000_000,
                reactivity: 0,
                supply_cap: i64::MAX as i128,
                enabled: true,
            };
            pool.queue_set_reserve(asset, &config);
            pool.set_reserve(asset);
        }
        pool.set_status(&0);
        self.submit(&pool, &self.lender, SUPPLY, usd, MILLION);
        pool
    }

    /// Ana's vault tokens go into a pool that reads SplitProof, and she takes a loan.
    fn guarded(&self, loan: i128) -> Pool<'a> {
        let vault = &self.f.vault;
        let pool = self.pool(&self.f.oracle.address, &vault.address);
        let tokens = vault.balance(&self.f.ana);
        self.submit(
            &pool,
            &self.f.ana,
            SUPPLY_COLLATERAL,
            &vault.address,
            tokens,
        );
        self.borrow(&pool, &self.f.ana, loan);
        pool
    }

    fn submit(&self, pool: &Pool, who: &Address, kind: u32, asset: &Address, amount: i128) {
        pool.submit(who, who, who, &self.request(kind, asset, amount));
    }

    fn request(&self, request_type: u32, asset: &Address, amount: i128) -> Vec<Request> {
        let address = asset.clone();
        vec![
            &self.f.e,
            Request {
                request_type,
                address,
                amount,
            },
        ]
    }

    fn borrow(&self, pool: &Pool, who: &Address, amount: i128) {
        self.submit(pool, who, BORROW, &self.usd.address, amount);
    }

    /// Pay everything back. The interest comes on top of the loan.
    fn repay(&self, pool: &Pool, who: &Address) {
        self.usd.mint(who, &(100 * USD));
        self.submit(pool, who, REPAY, &self.usd.address, self.usd.balance(who));
    }

    /// Anyone may try to sell off part of the loan. Blend's reason when it says no.
    fn liquidate(&self, pool: &Pool, percent: u32) -> Result<(), u32> {
        let bid = vec![&self.f.e, self.usd.address.clone()];
        let lot = vec![&self.f.e, self.f.vault.address.clone()];
        match pool.try_new_auction(&0, &self.f.ana, &bid, &lot, &percent) {
            Ok(_) => Ok(()),
            Err(Ok(error)) if error.is_type(soroban_sdk::xdr::ScErrorType::Contract) => {
                Err(error.get_code())
            }
            Err(_) => Err(NO_PRICE),
        }
    }

    fn publish(&self, value: i128) {
        let dollar = demo_feed::Asset::Stellar(self.usd.address.clone());
        self.f.feed.set_price(&dollar, &USD);
        self.f.publish(value);
    }

    /// Ana's shares when she is out of the pool and out of the vault.
    fn go_home(&self, pool: &Pool) -> i128 {
        let (ana, vault) = (&self.f.ana, &self.f.vault);
        let all = 2 * MILLION;
        self.submit(pool, ana, WITHDRAW_COLLATERAL, &vault.address, all);
        vault.withdraw(ana, &vault.balance(ana));
        self.f.shares.balance(ana)
    }
}

/// The same loan, the same night and the same fund. One borrower gives the shares to the pool, and
/// the other one goes through the vault.
#[test]
fn one_night_with_and_without_the_vault() {
    let m = market(MILLION, USD);
    let (f, shares) = (&m.f, &m.f.shares.address);
    let night = MILLION * NIGHT / ONE;
    assert_eq!(night, 1_132_994_900);

    let plain = m.pool(&f.feed.address, shares);
    let ben = Address::generate(&f.e);
    f.issuer.set_authorized(&plain.address, &true);
    f.give(&ben, MILLION);
    m.submit(&plain, &ben, SUPPLY_COLLATERAL, shares, MILLION);
    m.borrow(&plain, &ben, 500_000 * USD);
    let guarded = m.guarded(500_000 * USD);

    // The fund pays whoever holds the shares: the pool, and the vault.
    f.at(T0 + DAY);
    f.issuer.mint(&plain.address, &night);
    assert_eq!(plain.gulp(shares), night);
    f.pay(night);
    assert_eq!(plain.get_reserve(shares).data.backstop_credit, night);

    m.repay(&plain, &ben);
    m.repay(&guarded, &f.ana);
    m.submit(&plain, &ben, WITHDRAW_COLLATERAL, shares, 2 * MILLION);
    assert_eq!(f.shares.balance(&ben), MILLION);
    // 0.0001 shares stay in the vault for good.
    assert_eq!(m.go_home(&guarded), MILLION + night - vault::KEPT - 1);
}

/// A pool that closes every night is no use.
#[test]
fn the_pool_stays_open_every_night() {
    let m = market(MILLION, USD);
    let f = &m.f;
    let pool = m.guarded(100 * USD);
    let mut worth = USD;
    for day in 1..=30 {
        f.at(T0 + day * DAY);
        f.pay(f.vault.total_shares() * NIGHT / ONE);
        // Right after the payment it still counts the shares from before.
        assert_eq!(f.price(), Some(worth), "{day}");
        m.borrow(&pool, &f.ana, USD);
        f.at(T0 + day * DAY + HOUR);
        m.publish(USD);
        // From time to time nobody comes to take the new shares in.
        if day % 4 != 0 {
            worth = f.reopen();
        }
        assert_eq!(f.price(), Some(worth), "{day}");
        m.borrow(&pool, &f.ana, USD);
    }
    // Nothing new arrived, so there is nothing to take in.
    f.at(T0 + 31 * DAY);
    m.publish(USD);
    assert!(f.oracle.try_reopen(&f.vault.address).is_err());
    assert_eq!(f.price(), Some(10_034_045));
}

/// The new shares only count with a value from after they arrived.
#[test]
fn new_shares_need_a_new_value() {
    let f = fund(MILLION, USD);
    f.at(T0 + DAY);
    f.pay(MILLION * NIGHT / ONE);
    assert!(f.oracle.try_reopen(&f.vault.address).is_err());
    f.at(T0 + DAY + 1);
    f.publish(USD);
    f.reopen();
    assert!(f.oracle.try_reopen(&f.vault.address).is_err());
}

/// Somebody sends the vault half as many shares as it has. It costs them the shares, and the price
/// takes them in 2% at a time.
#[test]
fn a_gift_does_not_lift_the_price_at_once() {
    let f = fund(MILLION, USD);
    f.pay(MILLION / 2);
    assert_eq!(f.price(), Some(USD));
    for (day, price) in [(1, 10_200_000), (2, 10_404_000), (3, 10_612_080)] {
        f.at(T0 + day * DAY);
        f.publish(USD);
        assert_eq!(f.reopen(), price);
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
    }
}

#[test]
fn shares_the_issuer_takes_back_lower_the_price_at_once() {
    let m = market(SHARES, BEFORE);
    let pool = m.guarded(LOAN);
    m.f.issuer.clawback(&m.f.vault.address, &(SHARES / 2));
    assert_eq!(m.f.price(), Some(BEFORE / 2));
    assert_eq!(m.liquidate(&pool, 100), Ok(()));
}

#[test]
fn a_dividend_of_five_percent_is_not_a_crash() {
    let m = market(SHARES, BEFORE);
    let (f, pool) = (&m.f, m.guarded(LOAN));
    let date = f.announce(BEFORE, AFTER, AMOUNT);
    m.publish(BEFORE);
    assert_eq!(m.liquidate(&pool, PART), Err(HEALTHY_LOAN));

    // The value falls by what the fund pays, and the new shares are not here yet.
    f.at(date);
    m.publish(AFTER);
    assert_eq!(m.liquidate(&pool, PART), Err(NO_PRICE));
    f.at(date + 20 * HOUR);
    f.pay(SHARES * AMOUNT / AFTER);
    assert_eq!(f.status(), Status::Ready);
    // $23.98, as before.
    assert!((f.reopen() - 23_983 * USD / 1_000).abs() < USD / 10_000);
    assert_eq!(m.liquidate(&pool, PART), Err(HEALTHY_LOAN));
    m.repay(&pool, &f.ana);
    assert_eq!(m.go_home(&pool) / (UNIT / 100), 52_502);
}

#[test]
fn the_same_fall_with_no_dividend_can_be_liquidated_at_once() {
    let m = market(SHARES, BEFORE);
    let pool = m.guarded(LOAN);
    m.f.at(T0 + DAY);
    m.publish(AFTER);
    assert_eq!(m.f.price(), Some(AFTER));
    assert_eq!(m.liquidate(&pool, PART), Ok(()));
}

/// A dividend of 4.77% was announced, and what arrives does not explain the fall.
#[test]
fn a_fall_and_a_payment_that_do_not_match_give_no_price() {
    // A tenth of the shares, or a fall three times as large.
    for (shares, value) in [(10, AFTER), (100, BEFORE * 85 / 100)] {
        let m = market(SHARES, BEFORE);
        let (f, pool) = (&m.f, m.guarded(LOAN));
        let date = f.announce(BEFORE, AFTER, AMOUNT);
        f.at(date);
        m.publish(value);
        f.pay(SHARES * AMOUNT / AFTER * shares / 100);
        let status = f.status();
        assert!(matches!(status, Status::Closing | Status::ValueMoved));
        assert_eq!(m.liquidate(&pool, PART), Err(NO_PRICE));
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        // Paying back and leaving still work.
        m.repay(&pool, &f.ana);
        assert!(m.go_home(&pool) >= SHARES - vault::KEPT);
    }
}

/// The announcer says in time that the dividend is not coming. Then the fall is a real one.
#[test]
fn a_dividend_that_was_called_off_leaves_the_fall() {
    let m = market(SHARES, BEFORE);
    let (f, pool) = (&m.f, m.guarded(LOAN));
    let date = f.announce(BEFORE, AFTER, AMOUNT);
    f.vault.cancel();
    f.at(date);
    m.publish(AFTER);
    assert_eq!(f.price(), Some(AFTER));
    assert_eq!(m.liquidate(&pool, PART), Ok(()));
}

/// After the date nobody can call it off, liquidate a healthy loan, and let the shares arrive then. A
/// week later the dividend is not coming, and the fall counts.
#[test]
fn an_announced_dividend_protects_the_loan_for_a_week() {
    let m = market(SHARES, BEFORE);
    let (f, pool) = (&m.f, m.guarded(LOAN));
    let date = f.announce(BEFORE, AFTER, AMOUNT);
    for days in [0, 4, 7] {
        f.at(date + days * DAY);
        m.publish(AFTER);
        assert!(f.vault.try_cancel().is_err());
        assert_eq!(m.liquidate(&pool, PART), Err(NO_PRICE));
    }
    f.at(date + 7 * DAY + 1);
    assert_eq!(f.price(), Some(AFTER));
    assert_eq!(m.liquidate(&pool, PART), Ok(()));
}

/// The issuer takes a fifth of the shares back, and then the fund pays a dividend of a quarter. The
/// vault has as many shares as at the start, and each one is worth a fifth less.
#[test]
fn shares_taken_back_do_not_hide_a_dividend() {
    // Anyone writes the loss down with a mark, or right away with `reopen`.
    for marked in [true, false] {
        let f = fund(SHARES, BEFORE);
        f.issuer.clawback(&f.vault.address, &(SHARES / 5));
        if !marked {
            assert_eq!(f.reopen(), BEFORE * 4 / 5);
        }
        let date = T0 + 2 * DAY;
        f.vault.announce(&125, &100, &date);
        f.at(date - 7 * HOUR);
        f.publish(BEFORE);
        if marked {
            f.oracle.mark(&f.vault.address);
        }
        f.at(date);
        f.pay(f.vault.total_shares() / 4);
        // The feed repeats the old value, even after a day.
        for hours in [1, 25] {
            f.at(date + hours * HOUR);
            f.publish(BEFORE);
            assert!(f.oracle.try_reopen(&f.vault.address).is_err());
            assert_eq!(f.price(), None);
        }
        f.publish(BEFORE * 4 / 5);
        if marked {
            assert_eq!(f.reopen(), BEFORE * 4 / 5);
        } else {
            assert_eq!(f.status(), Status::NoMark);
        }
    }
}

/// The same, and nobody wrote anything down: no mark and no `reopen`. For a day nobody can borrow on the
/// old value of the shares.
#[test]
fn an_unmarked_dividend_waits_the_whole_day() {
    let m = market(SHARES, BEFORE);
    let (f, pool) = (&m.f, m.guarded(UNIT));
    f.issuer.clawback(&f.vault.address, &(SHARES / 5));
    let date = T0 + DAY;
    f.vault.announce(&125, &100, &date);
    f.at(date);
    f.pay(f.vault.total_shares() / 4);
    // The shares are worth $9,592, and the old value says $11,990.
    let more = m.request(BORROW, &m.usd.address, 10_200 * USD);
    for (hours, value) in [(1, BEFORE), (12, BEFORE * 101 / 100), (23, BEFORE)] {
        f.at(date + hours * HOUR);
        m.publish(value);
        assert_eq!(f.status(), Status::WaitingForPrice);
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        assert!(pool.try_submit(&f.ana, &f.ana, &f.ana, &more).is_err());
    }
    // A day later the fund has published the new value, and it counts.
    f.at(date + DAY);
    m.publish(BEFORE * 4 / 5);
    assert_eq!(f.reopen() / 10, BEFORE * 4 / 50);
}

/// The issuer freezes the vault. Its shares cannot leave, so nobody borrows more against them.
#[test]
fn a_frozen_vault_has_no_price() {
    let m = market(SHARES, BEFORE);
    let (f, pool) = (&m.f, m.guarded(UNIT));
    f.issuer.set_authorized(&f.vault.address, &false);
    assert_eq!((f.status(), f.price()), (Status::NoCount, None));
    let more = m.request(BORROW, &m.usd.address, UNIT);
    assert!(pool.try_submit(&f.ana, &f.ana, &f.ana, &more).is_err());
    f.issuer.set_authorized(&f.vault.address, &true);
    assert_eq!(f.price(), Some(BEFORE));
    m.borrow(&pool, &f.ana, UNIT);
}

/// The guardian looks the count up, and somebody comes in before the listing gets there.
#[test]
fn a_deposit_does_not_get_in_the_way_of_the_guardian() {
    let f = fund(SHARES, BEFORE);
    let seen = f.vault.share_info().multiplier;
    let ben = Address::generate(&f.e);
    f.give(&ben, SHARES);
    f.vault.deposit(&ben, &SHARES);
    assert_ne!(f.vault.share_info().multiplier, seen);
    let share = Asset::Other(Symbol::new(&f.e, "FUND"));
    let list = |multiplier| {
        let expected = expect(multiplier, BEFORE);
        let vault = &f.vault.address;
        f.oracle
            .try_list(vault, &share, &Source::Vault, &fund_rules(), &expected)
            .is_ok()
    };
    assert!(list(seen));
    assert!(!list(seen * 103 / 100));
}

/// One was announced and called off. The next one, of 1%, opens by itself like any other.
#[test]
fn a_cancelled_announcement_does_not_need_the_guardian() {
    let f = fund(SHARES, BEFORE);
    let date = T0 + 2 * DAY;
    f.vault.announce(&102, &100, &(T0 + DAY));
    f.vault.cancel();
    f.vault.announce(&101, &100, &date);
    f.at(date);
    f.pay(SHARES / 100);
    f.at(date + DAY);
    f.publish(BEFORE * 100 / 101);
    assert_eq!(f.status(), Status::Ready);
}
