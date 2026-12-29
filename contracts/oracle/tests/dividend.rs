//! A fund that pays its dividends in new shares, inside Blend's own pool contract as deployed on
//! Stellar.
//!
//! The nights are BENJI's: 0.011329949% on December 27, 2026. The large dividend is TECHX's of December
//! 2025: $1.143 on a share worth $23.98. Its value fell to $22.84 on December 26, the ex-date, and it was
//! payable on December 30. The month is all of BENJI's nights of December 2026 in one payment.

extern crate std;

mod common;

use common::{fund::*, *};
use demo_backstop::DemoBackstop;
use demo_vault_price::DemoVaultPrice;
use share_token::{ShareToken, ShareTokenClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::TokenClient,
    vec, Address, String, Symbol, Vec,
};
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
const FILL_LIQUIDATION: u32 = 6;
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

/// The 27 nights that BENJI paid in December 2026, one on top of the other: 0.2988%, with 18 decimals.
const MONTH: i128 = 2_988_380_992_009_184;

/// $1,000,000 of TECHX on the day before its ex-date, at $23.98 a share.
const TECHX: i128 = 417_014 * UNIT / 10;
/// Days from the ex-date to the payment, in WisdomTree's calendar for 2025: December 26 and 30.
const DAYS_TO_PAYMENT: u64 = 4;
/// The same part of the value as `LOAN` is of the 500 shares. Before the dividend Blend lends up to
/// $855,000 on the shares, and after it up to $814,353. Only a loan between the two can be sold.
const LARGE_LOAN: i128 = 834_000 * USD;
/// The smallest part of `LARGE_LOAN` that Blend sells after the fall, in percent. With less, the rest of
/// the loan is not healthy again.
const SMALLEST_SALE: u32 = 48;
/// The ledger of the sale in which the collateral is worth 1% more than the debt for the first time.
const WORTH_IT: u32 = 189;
/// What each borrower adds to pay the interest.
const EXTRA: i128 = 10_000 * USD;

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
        self.with_vault(&self.f.oracle.address, loan)
    }

    /// The same, in a pool that reads another oracle.
    fn with_vault(&self, oracle: &Address, loan: i128) -> Pool<'a> {
        let vault = &self.f.vault;
        let pool = self.pool(oracle, &vault.address);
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

    /// Ben's shares go into a pool as they are. It reads the feed, and he takes a loan.
    fn plain(&self, shares: i128, loan: i128) -> (Pool<'a>, Address) {
        let (f, fund) = (&self.f, &self.f.shares.address);
        let ben = Address::generate(&f.e);
        let pool = self.pool(&f.feed.address, fund);
        f.issuer.set_authorized(&pool.address, &true);
        f.give(&ben, shares);
        self.submit(&pool, &ben, SUPPLY_COLLATERAL, fund, shares);
        self.borrow(&pool, &ben, loan);
        (pool, ben)
    }

    /// The fund pays `shares` to the pool that holds them. The pool gives them to its insurance fund.
    fn pay_plain(&self, pool: &Pool, shares: i128) {
        let fund = &self.f.shares.address;
        self.f.issuer.mint(&pool.address, &shares);
        assert_eq!(pool.gulp(fund), shares);
        assert_eq!(pool.get_reserve(fund).data.backstop_credit, shares);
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

    /// Pay everything back. The interest comes on top of the loan. Returns the dollars left of it.
    fn repay(&self, pool: &Pool, who: &Address) -> i128 {
        self.usd.mint(who, &EXTRA);
        self.submit(pool, who, REPAY, &self.usd.address, self.usd.balance(who));
        self.usd.balance(who) - EXTRA
    }

    /// Anyone may try to sell off part of Ana's loan. Blend's reason when it says no.
    fn liquidate(&self, pool: &Pool, percent: u32) -> Result<(), u32> {
        self.sell(pool, &self.f.ana, &self.f.vault.address, percent)
    }

    fn sell(&self, pool: &Pool, who: &Address, asset: &Address, percent: u32) -> Result<(), u32> {
        let bid = vec![&self.f.e, self.usd.address.clone()];
        let lot = vec![&self.f.e, asset.clone()];
        match pool.try_new_auction(&0, who, &bid, &lot, &percent) {
            Ok(_) => Ok(()),
            Err(Ok(error)) if error.is_type(soroban_sdk::xdr::ScErrorType::Contract) => {
                Err(error.get_code())
            }
            Err(_) => Err(NO_PRICE),
        }
    }

    /// `who` takes all of a sale in one transaction: takes over the debt, pays it, and keeps the
    /// collateral. Returns the dollars paid and the collateral.
    fn buy(&self, pool: &Pool, of: &Address, asset: &Address, who: &Address) -> (i128, i128) {
        let e = &self.f.e;
        let ledger = e.ledger().sequence() + 1 + WORTH_IT;
        e.ledger().set_sequence_number(ledger);
        self.f.at(e.ledger().timestamp() + 5 * u64::from(WORTH_IT));
        self.usd.mint(who, &MILLION);
        let mut requests = self.request(FILL_LIQUIDATION, of, 100);
        requests.append(&self.request(REPAY, &self.usd.address, MILLION));
        requests.append(&self.request(WITHDRAW_COLLATERAL, asset, MILLION));
        pool.submit(who, who, who, &requests);
        let bought = TokenClient::new(e, asset).balance(who);
        (MILLION - self.usd.balance(who), bought)
    }

    fn publish(&self, value: i128) {
        let dollar = demo_feed::Asset::Stellar(self.usd.address.clone());
        self.f.feed.set_price(&dollar, &USD);
        self.f.publish(value);
    }

    /// The dollars that `who` owes and that the collateral does not cover, at this price of one.
    fn missing(&self, pool: &Pool, who: &Address, price: i128) -> i128 {
        let positions = pool.get_positions(who);
        let rate = pool.get_reserve(&self.usd.address).data.d_rate;
        let owed = positions.liabilities.get(1).unwrap() * rate / 1_000_000_000_000;
        let worth = positions.collateral.get(0).unwrap() * price / USD;
        (owed - worth).max(0)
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
    let (plain, ben) = m.plain(MILLION, 500_000 * USD);
    let guarded = m.guarded(500_000 * USD);

    // The fund pays whoever holds the shares: the pool, and the vault.
    f.at(T0 + DAY);
    m.pay_plain(&plain, night);
    f.pay(night);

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
    let date = f.announce(BEFORE, AMOUNT);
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
        let date = f.announce(BEFORE, AMOUNT);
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
    let date = f.announce(BEFORE, AMOUNT);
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
    let date = f.announce(BEFORE, AMOUNT);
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

/// A fund that pays once a month, and whose share stays at $1. Nobody announced the payment. The pool
/// never closes, and the whole month reaches the borrower who was there for it.
#[test]
fn a_month_in_one_payment_with_and_without_the_vault() {
    let m = market(MILLION, USD);
    let (f, shares) = (&m.f, &m.f.shares.address);
    let month = MILLION * MONTH / ONE;
    let (plain, ben) = m.plain(MILLION, 500_000 * USD);
    let guarded = m.guarded(500_000 * USD);

    let date = T0 + 27 * DAY;
    f.at(date);
    m.publish(USD);
    m.pay_plain(&plain, month);
    f.pay(month);
    assert_eq!(f.price(), Some(USD));
    m.borrow(&guarded, &f.ana, USD);
    // The next value is $1 too, and it is enough to take the new shares in.
    f.at(date + HOUR);
    m.publish(USD);
    assert_eq!(f.reopen(), 10_029_883);
    m.borrow(&guarded, &f.ana, USD);

    m.repay(&plain, &ben);
    m.repay(&guarded, &f.ana);
    m.submit(&plain, &ben, WITHDRAW_COLLATERAL, shares, 2 * MILLION);
    let (ben, ana) = (f.shares.balance(&ben), m.go_home(&guarded));
    assert_eq!(ben, MILLION);
    assert_eq!(ana, 10_029_883_808_917);
    proof(
        "A fund that pays once a month, one month",
        &std::format!(
            "the borrower gets ${} of ${}",
            amount(ben - MILLION),
            amount(month)
        ),
        &std::format!("the borrower gets ${}", amount(ana - MILLION)),
    );
}

/// The same month, announced. The value of a share does not fall, so for a day nothing shows that the
/// dividend is in it. The pool is closed for 30 hours, and then until somebody calls `reopen`.
#[test]
fn an_announced_month_closes_the_pool_for_thirty_hours() {
    let m = market(MILLION, USD);
    let f = &m.f;
    let pool = m.guarded(500_000 * USD);
    let date = f.announce(USD, USD * MONTH / ONE);
    m.publish(USD);
    m.borrow(&pool, &f.ana, USD);

    f.at(date - 6 * HOUR);
    assert_eq!((f.status(), f.price()), (Status::Closing, None));
    f.at(date);
    f.pay(MILLION * MONTH / ONE);
    let more = m.request(BORROW, &m.usd.address, USD);
    for hours in [0, 1, 12, 23] {
        f.at(date + hours * HOUR);
        m.publish(USD);
        assert_eq!(f.status(), Status::WaitingForPrice, "{hours}");
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        assert!(pool.try_submit(&f.ana, &f.ana, &f.ana, &more).is_err());
    }
    for hours in [24, 48] {
        f.at(date + hours * HOUR);
        m.publish(USD);
        assert_eq!((f.status(), f.price()), (Status::Ready, None));
    }
    assert_eq!(f.reopen(), 10_029_883);
    m.borrow(&pool, &f.ana, USD);
}

/// Coming in costs 0.1% at most, and a month is worth three times as much. Whoever comes in when the
/// month is nearly over takes a part of it from the others, unless it was announced before. Announcing
/// it later does not help.
#[test]
fn somebody_late_takes_a_part_of_a_month_that_was_not_announced() {
    let month = MILLION * MONTH / ONE;
    // As much as Ana has, and ten times as much. They take 994 and 1,807 of the 2,988 shares.
    for (size, taken) in [(1, 9_936_936_491), (10, 18_074_547_695)] {
        for announced_later in [false, true] {
            let f = fund(MILLION, USD);
            let eve = Address::generate(&f.e);
            f.give(&eve, size * MILLION);
            f.at(T0 + 25 * DAY);
            let tokens = f.vault.deposit(&eve, &(size * MILLION));
            if announced_later {
                f.announce_unmarked(USD, USD * MONTH / ONE);
            }
            // The fund only pays for the shares that were there all month.
            f.at(T0 + 27 * DAY);
            f.pay(month);
            f.vault.withdraw(&eve, &tokens);
            assert_eq!(f.shares.balance(&eve), size * MILLION + taken);
            let ana = f.vault.shares_of(&f.ana);
            assert!((MILLION + month - taken - ana).abs() < UNIT / 100);
        }
    }

    // Announced when the month starts: nobody comes in until a week after it is paid.
    let f = fund(MILLION, USD);
    let (eve, date) = (Address::generate(&f.e), T0 + 27 * DAY);
    f.give(&eve, MILLION);
    f.vault.announce(&1_002_988, &1_000_000, &date);
    for day in [0, 26, 27, 34] {
        f.at(T0 + day * DAY);
        if day == 27 {
            f.pay(month);
        }
        assert!(f.vault.try_deposit(&eve, &MILLION).is_err(), "{day}");
    }
    f.at(date + 7 * DAY + 1);
    f.vault.deposit(&eve, &MILLION);
    assert!(f.vault.shares_of(&f.ana) >= MILLION + month - vault::KEPT);
}

/// What the two borrowers and the others have when the dividend is paid and both loans are closed.
struct Day {
    /// Ben, in Blend alone: his shares, and the dollars left of his loan after he paid the rest back.
    ben: (i128, i128),
    /// Ana, in Blend with SplitProof.
    ana: (i128, i128),
    /// The shares that Blend gave to its insurance fund.
    lost: i128,
    /// What the liquidator paid, and the shares it took.
    sale: (i128, i128),
}

/// TECHX from its ex-date to its payment, with the same shares and the same loan in both pools, until
/// both borrowers have paid back and taken their shares out. When Blend sells Ben's loan, it is the
/// smallest part that it accepts, and the liquidator buys as soon as it earns 1%.
fn dividend_day(loan: i128) -> Day {
    let m = market(TECHX, BEFORE);
    let (f, shares) = (&m.f, &m.f.shares.address);
    let date = f.announce(BEFORE, AMOUNT);
    m.publish(BEFORE);
    let (plain, ben) = m.plain(TECHX, loan);
    let guarded = m.guarded(loan);
    assert_eq!(m.sell(&plain, &ben, shares, PART), Err(HEALTHY_LOAN));
    assert_eq!(m.liquidate(&guarded, PART), Err(HEALTHY_LOAN));

    // The value of a share falls by the dividend, and somebody tries to sell both loans.
    f.at(date);
    m.publish(AFTER);
    assert_eq!(m.liquidate(&guarded, SMALLEST_SALE), Err(NO_PRICE));
    let liquidator = Address::generate(&f.e);
    f.issuer.set_authorized(&liquidator, &true);
    let sale = match m.sell(&plain, &ben, shares, SMALLEST_SALE) {
        Ok(()) => m.buy(&plain, &ben, shares, &liquidator),
        Err(refused) => {
            assert_eq!(refused, HEALTHY_LOAN);
            (0, 0)
        }
    };

    // The new shares come four days later, for everybody who had shares before the fall. The feed
    // repeats the value every day, and nobody can sell Ana's loan meanwhile.
    for days in 1..=DAYS_TO_PAYMENT {
        f.at(date + days * DAY);
        m.publish(AFTER);
        assert_eq!(m.liquidate(&guarded, SMALLEST_SALE), Err(NO_PRICE));
    }
    let new = TECHX * AMOUNT / AFTER;
    m.pay_plain(&plain, new);
    f.pay(new);
    f.reopen();
    assert_eq!(m.liquidate(&guarded, PART), Err(HEALTHY_LOAN));

    let left = (m.repay(&plain, &ben), m.repay(&guarded, &f.ana));
    m.submit(&plain, &ben, WITHDRAW_COLLATERAL, shares, 2 * MILLION);
    Day {
        ben: (f.shares.balance(&ben), left.0),
        ana: (m.go_home(&guarded), left.1),
        lost: new,
        sale,
    }
}

/// What shares and dollars are worth together after the dividend.
fn worth((shares, dollars): (i128, i128)) -> i128 {
    shares * AFTER / UNIT + dollars
}

/// The dividend, and what the liquidator earned. The second part needs a loan as large as this one, and
/// it grows with the part of the loan that is sold and with every ledger the liquidator waits.
#[test]
fn what_dividend_day_costs_without_splitproof() {
    let day = dividend_day(LARGE_LOAN);
    let (alone, with) = (worth(day.ben), worth(day.ana));
    let earned = worth((day.sale.1, -day.sale.0));
    // 23,935.90 of the 41,701.40 shares, against 43,788.30.
    assert_eq!((day.ben.0, day.ana.0), (239_359_041_424, 437_882_957_005));
    // $946,771.46 against $998,917.38, with the loan paid back in both.
    assert_eq!((alone, with), (9_467_714_577_547, 9_989_173_817_653));
    // 2,086.90 shares worth $47,664.70 for the insurance fund, and $5,408.34 for the liquidator.
    assert_eq!(day.lost, 20_868_958_056);
    assert_eq!(worth((day.lost, 0)), 476_647_001_999);
    assert_eq!(day.sale, (4_003_555_810_878, 177_654_958_576));
    assert_eq!(earned, 54_083_442_997);
    // The rest is interest. Ana owes the whole loan for the four days, and Ben about half of it.
    let interest = worth((day.lost, 0)) + earned - (with - alone);
    assert!((0..1_000 * USD).contains(&interest), "{interest}");
    proof(
        "TECHX, from its fall to its payment",
        &std::format!(
            "the borrower has ${}, a liquidator ${}",
            amount(alone),
            amount(earned)
        ),
        &std::format!("the borrower has ${}", amount(with)),
    );
}

/// The vault on its own, with the usual price: the value of a share, times the shares in a token. The loan
/// is sold before the dividend is paid, and the dividend of the shares that were sold goes with them.
#[test]
fn the_vault_alone_does_not_stop_the_sale() {
    let m = market(TECHX, BEFORE);
    let (f, vault) = (&m.f, &m.f.vault);
    let share = Asset::Other(Symbol::new(&f.e, "FUND"));
    let oracle =
        f.e.register(DemoVaultPrice, (&f.feed.address, &vault.address, share));
    let date = f.announce(BEFORE, AMOUNT);
    m.publish(BEFORE);
    let pool = m.with_vault(&oracle, LARGE_LOAN);
    assert_eq!(m.liquidate(&pool, PART), Err(HEALTHY_LOAN));

    f.at(date);
    m.publish(AFTER);
    assert_eq!(m.liquidate(&pool, SMALLEST_SALE), Ok(()));
    let liquidator = Address::generate(&f.e);
    f.issuer.set_authorized(&liquidator, &true);
    let (paid, tokens) = m.buy(&pool, &f.ana, &vault.address, &liquidator);

    f.at(date + DAYS_TO_PAYMENT * DAY);
    m.publish(AFTER);
    f.pay(TECHX * AMOUNT / AFTER);
    let left = m.repay(&pool, &f.ana);
    let borrower = worth((m.go_home(&pool), left));
    vault.withdraw(&liquidator, &tokens);
    let earned = worth((f.shares.balance(&liquidator), -paid));
    // Without the vault too, the borrower has $946,771.46.
    assert_eq!(amount(borrower), "974,130.19");
    assert_eq!(amount(earned), "25,714.31");
    proof(
        "TECHX, when the vault does not wait",
        &std::format!(
            "vault alone: ${}, a liquidator ${}",
            amount(borrower),
            amount(earned)
        ),
        &std::format!(
            "the borrower has ${}",
            amount(worth(dividend_day(LARGE_LOAN).ana))
        ),
    );
}

/// Up to the loan that Blend allows after the fall, nobody can sell anything. Only the dividend is lost.
#[test]
fn a_smaller_loan_only_loses_the_dividend() {
    for loan in [500_000 * USD, 814_000 * USD] {
        let day = dividend_day(loan);
        assert_eq!(day.sale, (0, 0));
        assert_eq!((day.ben.0, day.ana.0), (TECHX, 437_882_957_005));
        assert_eq!(day.ben.1, day.ana.1);
        assert_eq!(TECHX + day.lost - day.ana.0, vault::KEPT + 51);
    }
}

/// The fund really loses `fall` percent on the day of its dividend, on top of it. Nobody can sell the loan
/// while SplitProof has no price. `limit` is the loan, in percent of the value of $1,000,000 before the
/// day. Returns the dollars that are missing when there is a price again: what Ana owes, less what her
/// shares are worth.
fn crash_on_dividend_day(limit: i128, fall: i128, arrives: bool) -> i128 {
    let m = market(TECHX, BEFORE);
    let f = &m.f;
    let date = f.announce(BEFORE, AMOUNT);
    m.publish(BEFORE);
    let pool = m.guarded(MILLION * limit / 100);
    let value = AFTER * (100 - fall) / 100;
    let relist = || {
        let share = Asset::Other(Symbol::new(&f.e, "FUND"));
        let shares = f.vault.share_info().multiplier;
        let expected = expect(shares, value * shares / ONE);
        let (vault, rules) = (&f.vault.address, fund_rules());
        let listed = f
            .oracle
            .try_list(vault, &share, &Source::Vault, &rules, &expected);
        listed.is_ok()
    };

    // The dividend explains only a part of the fall, so nobody but the guardian can open it again.
    let last = if arrives { DAYS_TO_PAYMENT } else { 7 };
    for days in 0..=last {
        f.at(date + days * DAY);
        m.publish(value);
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        assert_eq!(m.liquidate(&pool, 100), Err(NO_PRICE));
    }
    if arrives {
        f.pay(TECHX * AMOUNT / AFTER);
        assert_eq!(f.status(), Status::ValueMoved);
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        assert!(relist());
    } else {
        // A week later the fall counts, and it takes nobody.
        f.at(date + 7 * DAY + 1);
    }

    // From here on the pool answers again.
    assert_ne!(m.liquidate(&pool, 100), Err(NO_PRICE));
    m.missing(&pool, &f.ana, f.price().unwrap())
}

/// The same fall in Blend alone, where it can be liquidated at once. The dividend changes nothing there,
/// because it goes to the insurance fund.
fn crash_in_blend_alone(limit: i128, fall: i128) -> i128 {
    let m = market(TECHX, BEFORE);
    let (pool, ben) = m.plain(TECHX, MILLION * limit / 100);
    let value = AFTER * (100 - fall) / 100;
    m.publish(value);
    let sale = m.sell(&pool, &ben, &m.f.shares.address, 100);
    assert_ne!(sale, Err(NO_PRICE));
    m.missing(&pool, &ben, value)
}

/// Nobody can liquidate while the dividend is on its way, so the size of the loan is what covers the
/// lender. Each loan here covers a real fall of so much on top of the dividend, even if that never arrives.
/// Every 5% less of a loan covers a fall of 5% more.
#[test]
fn a_loan_limit_covers_a_crash_on_the_day_of_a_dividend() {
    for (limit, fall) in [(65, 30), (70, 25), (75, 20), (80, 15), (85, 10)] {
        for arrives in [true, false] {
            assert_eq!(
                crash_on_dividend_day(limit, fall, arrives),
                0,
                "{limit} {fall}"
            );
        }
        // Just past it, dollars are missing.
        assert!(
            crash_on_dividend_day(limit, fall + 5, true) > 0,
            "{limit} {fall}"
        );
    }
}

/// A real fall of 20% on that day. In Blend alone the loan can be sold at once, and the lender still misses
/// more than with SplitProof when the dividend arrives, because it stays with the loan. If it never arrives,
/// the wait costs a week of interest.
#[test]
fn what_a_crash_on_dividend_day_leaves_missing() {
    let day = |limit| {
        let (alone, with) = (
            crash_in_blend_alone(limit, 20),
            crash_on_dividend_day(limit, 20, true),
        );
        [alone, with, crash_on_dividend_day(limit, 20, false)].map(amount)
    };
    assert_eq!(day(75), ["0.00"; 3]);
    assert_eq!(day(80), ["38,032.02", "987.96", "39,887.50"]);
    let (small, large) = (day(70), day(85));
    assert_eq!(small, ["0.00"; 3]);
    assert_eq!(large, ["88,032.02", "51,165.91", "90,191.06"]);
    proof(
        "TECHX really falls 20% more, loan of $700,000",
        &std::format!("${} of debt not covered", small[0]),
        &std::format!("${} not covered, dividend or not", small[1]),
    );
    proof(
        "TECHX really falls 20% more, loan of $850,000",
        &std::format!("${} of debt not covered", large[0]),
        &std::format!(
            "${} not covered, or ${} with no dividend",
            large[1],
            large[2]
        ),
    );
}

/// The page lets whoever opens a pool choose the size of the loans. What it shows is this: for each size and
/// each real fall on the day of a dividend, the dollars that are missing for a loan on $1,000,000.
/// `UPDATE=1 cargo test --test dividend the_page` writes the file again.
#[test]
fn the_page_shows_what_each_loan_size_leaves_missing() {
    let sizes = [70, 75, 80, 85].map(|limit| {
        std::thread::spawn(move || {
            [10, 15, 20, 25, 30].map(|fall| {
                let alone = crash_in_blend_alone(limit, fall);
                let [with, never] = [true, false].map(|paid| crash_on_dividend_day(limit, fall, paid));
                let [alone, with, never] = [alone, with, never].map(|missing| (missing + UNIT / 2) / UNIT);
                std::format!(
                    r#"  {{"loan": {limit}, "fall": {fall}, "alone": {alone}, "with": {with}, "never": {never}}}"#
                )
            })
        })
    });
    let rows: std::vec::Vec<_> = sizes
        .into_iter()
        .flat_map(|size| size.join().unwrap())
        .collect();
    let found = std::format!("[\n{}\n]\n", rows.join(",\n"));
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../../web/src/loan-sizes.json");
    if std::env::var_os("UPDATE").is_some() {
        std::fs::write(file, &found).unwrap();
    }
    assert_eq!(std::fs::read_to_string(file).unwrap(), found);
}
