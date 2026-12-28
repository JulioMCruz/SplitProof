//! A vault that keeps a fund's dividends for the people who put their shares in it.
//!
//! Put fund shares in and get vault tokens. Leave the tokens as collateral in a lending pool, or send
//! them to somebody else. When the fund pays a dividend in new shares, it pays the vault, because the
//! vault holds the shares. The number of tokens stays the same, so each one stands for more shares.
//! Whoever brings a token back takes its part of everything.
//!
//! In a pool without a vault the dividend lands in the pool itself, and Blend's `gulp` gives it to the
//! pool's backstop.
//!
//! **Nobody runs the vault.** It has no owner, it cannot be changed, and shares only leave it when
//! somebody burns tokens. One account, the announcer, may say that a large dividend is coming, so that
//! an oracle does not take the fall in value for a crash. It cannot touch a share, and leaving always
//! works. But it is trusted to speak in time and to be right. It can call a dividend off until the
//! second before its date, and then nothing below protects that dividend. With a wrong announcement
//! nobody comes in and the oracle has no price until a week after its date, and with one after another
//! that lasts for as long as it keeps announcing.
//!
//! **Nobody takes another person's dividend:**
//!
//! - *A small one that comes every night.* Whoever comes in pays for the shares and for the nights since
//!   the last payment, at least one, each as good as the best one of the last days. So coming in a
//!   minute before the payment and leaving a minute later earns nothing. In return, a deposit starts to
//!   earn with its second night. All this costs 0.1% at most, about nine nights of BENJI. When more than
//!   that arrives at once and nobody announced it, a late deposit can still take a part of the rest.
//! - *A large one that was announced.* Nobody comes in from the announcement until a week after its
//!   date, even when its shares seem to be here, because somebody else can have sent them. Funds count
//!   their holders before the value of a share falls, so it has to be announced before they count. One
//!   that is paid more than a week late counts as not announced, and a late deposit can take a part of
//!   it. Leaving is always possible, and leaves behind what has not arrived.
//!
//! The vault answers `share_info` like `share-token` does, so SplitProof can read it with
//! `Source::Vault`.
#![no_std]

mod token;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::{StellarAssetClient, TokenClient},
    Address, Env, String, I256,
};

/// One share per token, with 18 decimals.
pub const ONE: i128 = 1_000_000_000_000_000_000;
/// Tokens of the first deposit that stay in the vault forever: 0.0001. They make it pointless to
/// inflate the value of a token before somebody else comes in.
pub const KEPT: i128 = 1_000;

const DAY: u64 = 86_400;
const WEEK: u64 = 7 * DAY;
const BPS: i128 = 10_000;
/// The most that coming in costs, in basis points of the shares. Larger dividends are announced.
const MAX_ENTRY_BPS: i128 = 10;
/// An announced dividend has arrived when nine tenths of its shares did. The announcement is an
/// estimate, because the number of new shares depends on their value on that day.
const ARRIVED_BPS: i128 = 9_000;
/// How far ahead a dividend can be announced.
const AHEAD: u64 = 30 * DAY;
/// How long to wait for its shares after its date, and how long nobody comes in, whether they arrived
/// or not. Shares that arrive later count as not announced.
pub const PATIENCE: u64 = 7 * DAY;
/// A token that stands for less than this lost nearly everything to the issuer. There are too few
/// shares left to divide them fairly with somebody who comes in.
const LEAST: i128 = ONE / 1_000;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum VaultError {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    InvalidExpiration = 4,
    Overflow = 5,
    /// Too little to give anything back for it, or too little left in the vault.
    TooLittle = 6,
    /// A dividend adds shares: `num` has to be more than `den`, and less than twice as much.
    InvalidRatio = 7,
    /// The date has to be ahead, and at most 30 days away. After it, an announcement stands as it is.
    InvalidDate = 8,
    /// Another dividend was announced and has not arrived yet. Or somebody wants to come in, and it is
    /// less than a week after the date of the last one.
    DividendPending = 9,
    /// No dividend is on its way.
    NothingPending = 10,
    /// The issuer of the fund froze the vault, so no share can leave it.
    Frozen = 11,
}

/// A large dividend that the fund announced.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dividend {
    pub id: u32,
    /// Shares per token when it was announced, and once it is paid, with 18 decimals.
    pub before: i128,
    pub after: i128,
    /// When the value of a share falls, in Unix seconds. The new shares may arrive earlier or later.
    pub effective_at: u64,
}

/// What an oracle needs, in the same words as `share-token`. Zeros mean "none".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareInfo {
    /// Shares per token right now, with 18 decimals.
    pub multiplier: i128,
    /// The last announced dividend that arrived.
    pub action_id: u32,
    /// Its date, or when the vault started. Shares that arrive without an announcement do not change
    /// it, so nobody can keep an oracle waiting by sending a little every hour.
    pub effective_at: u64,
    /// The announced dividend that is on its way. It stays here until its shares arrive, even when
    /// its date has passed.
    pub next_action_id: u32,
    pub next_multiplier: i128,
    pub next_effective_at: u64,
    /// The vault counts its own shares, so always now.
    pub checked_at: u64,
}

/// The count of shares as last recorded.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct Count {
    multiplier: i128,
    action_id: u32,
    effective_at: u64,
}

/// What a night brings, from the dividends that nobody announced. Rates have 18 decimals.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct Pace {
    /// The best night since `week`, and the best one of the week before.
    best: i128,
    before: i128,
    week: u64,
    /// What the vault was told at the start. A night never counts as less.
    least: i128,
    /// The nights until this moment were paid.
    paid_until: u64,
}

impl Pace {
    fn night(&self) -> i128 {
        self.best.max(self.before).max(self.least)
    }
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Fund,
    Announcer,
    Name,
    Symbol,
    Supply,
    NextId,
    Count,
    Pace,
    Dividend,
    Balance(Address),
    Allowance(Address, Address),
}

#[contractevent(topics = ["deposit"])]
pub struct Deposit {
    #[topic]
    pub from: Address,
    pub shares: i128,
    pub tokens: i128,
}

#[contractevent(topics = ["withdraw"])]
pub struct Withdraw {
    #[topic]
    pub from: Address,
    pub tokens: i128,
    pub shares: i128,
}

/// Shares arrived or left without anybody coming in or out.
#[contractevent(topics = ["count_changed"])]
pub struct CountChanged {
    pub before: i128,
    pub after: i128,
    /// The announced dividend that this was, or the last one before it.
    pub action_id: u32,
}

#[contractevent(topics = ["dividend_announced"], data_format = "single-value")]
pub struct DividendAnnounced {
    pub dividend: Dividend,
}

#[contractevent(topics = ["dividend_cancelled"], data_format = "single-value")]
pub struct DividendCancelled {
    pub dividend: Dividend,
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// `fund` is the asset whose shares the vault holds. If its issuer approves every holder, it has
    /// to approve this vault too. `night` is what the fund pays per share every night, with 18
    /// decimals, or 0. Coming in never costs less than this per night, so that nobody can make the
    /// vault forget it. Take a careful one: if the fund pays far less for weeks, coming in ends up
    /// costing the full 0.1%.
    pub fn __constructor(
        e: Env,
        fund: Address,
        announcer: Address,
        night: i128,
        name: String,
        symbol: String,
    ) {
        let now = e.ledger().timestamp();
        if night < 0 {
            panic_with_error!(&e, VaultError::NegativeAmount);
        }
        let store = e.storage().instance();
        store.set(&Key::Fund, &fund);
        store.set(&Key::Announcer, &announcer);
        store.set(&Key::Name, &name);
        store.set(&Key::Symbol, &symbol);
        store.set(&Key::Supply, &0i128);
        store.set(&Key::NextId, &1u32);
        store.set(
            &Key::Count,
            &Count {
                multiplier: ONE,
                action_id: 0,
                effective_at: now,
            },
        );
        store.set(
            &Key::Pace,
            &Pace {
                best: night,
                before: 0,
                week: now,
                least: night,
                paid_until: now,
            },
        );
    }

    /// Put shares in, and get tokens for them. See the top of this file for what coming in costs.
    pub fn deposit(e: Env, from: Address, shares: i128) -> i128 {
        from.require_auth();
        record(&e);
        if pending(&e).is_some() || just_had_one(&e) {
            panic_with_error!(&e, VaultError::DividendPending);
        }
        let me = e.current_contract_address();
        let first = token::supply(&e) == 0;
        let tokens = if first {
            shares - KEPT
        } else {
            mul_div(&e, shares, ONE, entry(&e))
        };
        if shares <= 0 || tokens <= 0 || multiplier(&e) < LEAST {
            panic_with_error!(&e, VaultError::TooLittle);
        }
        if first {
            token::create(&e, &me, KEPT);
            // The fund owes an empty vault nothing.
            let mut pace = pace(&e);
            pace.paid_until = e.ledger().timestamp();
            e.storage().instance().set(&Key::Pace, &pace);
        }
        fund(&e).transfer(&from, &me, &shares);
        token::create(&e, &from, tokens);
        recount(&e);
        Deposit {
            from,
            shares,
            tokens,
        }
        .publish(&e);
        tokens
    }

    /// Bring tokens back, and get their part of all the shares in the vault.
    pub fn withdraw(e: Env, from: Address, tokens: i128) -> i128 {
        from.require_auth();
        record(&e);
        if tokens <= 0 {
            panic_with_error!(&e, VaultError::TooLittle);
        }
        let shares = mul_div(&e, tokens, held(&e), token::supply(&e).max(1));
        if shares <= 0 {
            panic_with_error!(&e, VaultError::TooLittle);
        }
        token::destroy(&e, &from, tokens);
        fund(&e).transfer(&e.current_contract_address(), &from, &shares);
        recount(&e);
        Withdraw {
            from,
            tokens,
            shares,
        }
        .publish(&e);
        shares
    }

    /// Record the shares that arrived since the last time. Anyone can call it. Coming in and out does
    /// the same.
    pub fn sync(e: Env) -> ShareInfo {
        record(&e);
        extend_instance(&e);
        Self::share_info(e)
    }

    /// Say that a large dividend is coming: 5% more shares is `num = 105, den = 100`. Its size is an
    /// estimate, and it counts as here when nine tenths of it are. So say it as exactly as you can: with
    /// one that is too large the oracle waits the whole week, and with one that is too small a part of
    /// the dividend, or a gift, already passes for all of it. Announcer only.
    pub fn announce(e: Env, num: u32, den: u32, effective_at: u64) -> Dividend {
        require_announcer(&e);
        record(&e);
        if pending(&e).is_some() {
            panic_with_error!(&e, VaultError::DividendPending);
        }
        let now = e.ledger().timestamp();
        if effective_at <= now || effective_at > now + AHEAD {
            panic_with_error!(&e, VaultError::InvalidDate);
        }
        let store = e.storage().instance();
        let id: u32 = store.get(&Key::NextId).unwrap();
        store.set(&Key::NextId, &(id + 1));
        let before = count(&e).multiplier;
        let dividend = Dividend {
            id,
            before,
            after: grown(&e, before, num, den),
            effective_at,
        };
        save_dividend(&e, dividend)
    }

    /// Fix the size of the announced dividend before its date, which stays. Announcer only.
    pub fn correct(e: Env, num: u32, den: u32) -> Dividend {
        let mut dividend = still_ahead(&e);
        dividend.after = grown(&e, dividend.before, num, den);
        save_dividend(&e, dividend)
    }

    /// Say before its date that the announced dividend is not coming. Announcer only. Nothing checks
    /// that this is true: if it comes anyway, it counts as not announced.
    pub fn cancel(e: Env) {
        let dividend = still_ahead(&e);
        e.storage().instance().remove(&Key::Dividend);
        DividendCancelled { dividend }.publish(&e);
    }

    /// Shares per token and the dividend on its way, read at the same instant. When the issuer took
    /// shares back, this knows before anybody calls `sync`. There is no answer while the vault is
    /// frozen, so an oracle has no price for shares that cannot leave.
    pub fn share_info(e: Env) -> ShareInfo {
        if is_frozen(&e) {
            panic_with_error!(&e, VaultError::Frozen);
        }
        let now = e.ledger().timestamp();
        let mut count = count(&e);
        count.multiplier = count.multiplier.min(multiplier(&e));
        let next = pending(&e);
        ShareInfo {
            multiplier: count.multiplier,
            action_id: count.action_id,
            effective_at: count.effective_at,
            next_action_id: next.as_ref().map_or(0, |d| d.id),
            next_multiplier: next.as_ref().map_or(0, |d| d.after),
            next_effective_at: next.as_ref().map_or(0, |d| d.effective_at),
            checked_at: now,
        }
    }

    /// The announced dividend that has not arrived yet.
    pub fn next_dividend(e: Env) -> Option<Dividend> {
        pending(&e)
    }

    /// Shares that one token costs right now, with 18 decimals: the ones it stands for, and the nights
    /// that the fund still has to pay.
    pub fn entry_price(e: Env) -> i128 {
        entry(&e)
    }

    /// The shares that the tokens of `id` would get back right now.
    pub fn shares_of(e: Env, id: Address) -> i128 {
        mul_div(
            &e,
            token::balance(&e, &id),
            held(&e),
            token::supply(&e).max(1),
        )
    }

    /// All the shares in the vault.
    pub fn total_shares(e: Env) -> i128 {
        held(&e)
    }

    pub fn total_supply(e: Env) -> i128 {
        token::supply(&e)
    }

    pub fn fund(e: Env) -> Address {
        e.storage().instance().get(&Key::Fund).unwrap()
    }

    pub fn announcer(e: Env) -> Address {
        e.storage().instance().get(&Key::Announcer).unwrap()
    }
}

fn fund(e: &Env) -> TokenClient<'_> {
    TokenClient::new(e, &Vault::fund(e.clone()))
}

fn held(e: &Env) -> i128 {
    fund(e).balance(&e.current_contract_address())
}

/// Only a classic Stellar asset can answer this. Any other fund counts as not frozen.
fn is_frozen(e: &Env) -> bool {
    let fund = StellarAssetClient::new(e, &Vault::fund(e.clone()));
    matches!(
        fund.try_authorized(&e.current_contract_address()),
        Ok(Ok(false))
    )
}

/// What a token really stands for right now, recorded or not.
fn multiplier(e: &Env) -> i128 {
    match token::supply(e) {
        0 => ONE,
        supply => mul_div(e, held(e), ONE, supply),
    }
}

fn count(e: &Env) -> Count {
    e.storage().instance().get(&Key::Count).unwrap()
}

fn pace(e: &Env) -> Pace {
    e.storage().instance().get(&Key::Pace).unwrap()
}

/// Take in what happened to the shares since the last time.
fn record(e: &Env) {
    let (now, real) = (e.ledger().timestamp(), multiplier(e));
    let store = e.storage().instance();
    let mut count = count(e);
    let before = count.multiplier;

    let arrived = pending(e).filter(|next| next.effective_at <= now && has_arrived(e, next));
    if let Some(dividend) = arrived {
        count.action_id = dividend.id;
        count.effective_at = dividend.effective_at;
        store.remove(&Key::Dividend);
    } else if real == before {
        return;
    } else if real > before {
        learn(e, mul_div(e, real - before, ONE, before.max(1)));
    }
    count.multiplier = real;
    store.set(&Key::Count, &count);
    CountChanged {
        before,
        after: real,
        action_id: count.action_id,
    }
    .publish(e);
}

/// Coming in and out leaves a little more to the others. That is not a dividend.
fn recount(e: &Env) {
    let mut count = count(e);
    count.multiplier = multiplier(e);
    e.storage().instance().set(&Key::Count, &count);
    extend_instance(e);
}

/// Remember what a night brings, and which ones were paid. Several at once count as that many.
fn learn(e: &Env, rate: i128) {
    let (now, mut pace) = (e.ledger().timestamp(), pace(e));
    if now >= pace.week + WEEK {
        pace.before = pace.best;
        pace.best = 0;
        pace.week = now;
    }
    let unpaid = now - pace.paid_until;
    let nights = ((unpaid + DAY / 2) / DAY).max(1);
    pace.best = pace.best.max(rate / nights as i128);
    // A payment settles the nights it is worth, and a quarter more because they are not all alike. So
    // sending a little to the vault does not settle what the fund still has to pay. When it pays many
    // late nights one by one, the quarters can add up to one that nobody is charged for.
    let settles = mul_div(e, rate, (DAY + DAY / 4) as i128, pace.night().max(1));
    pace.paid_until += settles.min(unpaid as i128) as u64;
    e.storage().instance().set(&Key::Pace, &pace);
}

/// Shares that one token costs to somebody who comes in. Sending a little to the vault can only make
/// it dearer, and never by more than 0.1%. A gift worth many nights keeps it dear for some weeks.
fn entry(e: &Env) -> i128 {
    let (multiplier, pace) = (multiplier(e).max(1), pace(e));
    let nights = (e.ledger().timestamp() - pace.paid_until) / DAY + 1;
    let most = ONE * MAX_ENTRY_BPS / BPS;
    let unpaid = pace.night().saturating_mul(nights as i128).min(most);
    multiplier + mul_div(e, multiplier, unpaid, ONE) + 1
}

/// The announced dividend, until it arrives or it is too late.
fn pending(e: &Env) -> Option<Dividend> {
    let next: Option<Dividend> = e.storage().instance().get(&Key::Dividend);
    next.filter(|next| e.ledger().timestamp() <= next.effective_at + PATIENCE)
}

/// Is it less than a week after the date of the last dividend that arrived? A gift of nine tenths of it
/// looks the same, and then the real one is still to come.
fn just_had_one(e: &Env) -> bool {
    let last = count(e);
    last.action_id > 0 && e.ledger().timestamp() <= last.effective_at + PATIENCE
}

/// The announced dividend, while the announcer can still change it. After its date the value of a share
/// has fallen, and calling it off would let somebody take it or sell healthy loans.
fn still_ahead(e: &Env) -> Dividend {
    require_announcer(e);
    record(e);
    let Some(dividend) = pending(e) else {
        panic_with_error!(e, VaultError::NothingPending);
    };
    if dividend.effective_at <= e.ledger().timestamp() {
        panic_with_error!(e, VaultError::InvalidDate);
    }
    dividend
}

fn has_arrived(e: &Env, next: &Dividend) -> bool {
    multiplier(e) >= next.before + mul_div(e, next.after - next.before, ARRIVED_BPS, BPS)
}

fn save_dividend(e: &Env, dividend: Dividend) -> Dividend {
    e.storage().instance().set(&Key::Dividend, &dividend);
    DividendAnnounced {
        dividend: dividend.clone(),
    }
    .publish(e);
    dividend
}

fn grown(e: &Env, before: i128, num: u32, den: u32) -> i128 {
    if num <= den || num as u64 >= 2 * den as u64 {
        panic_with_error!(e, VaultError::InvalidRatio);
    }
    mul_div(e, before, num as i128, den as i128)
}

fn require_announcer(e: &Env) {
    Vault::announcer(e.clone()).require_auth();
    extend_instance(e);
}

/// `a * b / d`, rounded down, without overflowing in the middle. All inputs are positive or zero.
fn mul_div(e: &Env, a: i128, b: i128, d: i128) -> i128 {
    if let Some(product) = a.checked_mul(b) {
        return product / d;
    }
    let wide = I256::from_i128(e, a)
        .mul(&I256::from_i128(e, b))
        .div(&I256::from_i128(e, d));
    match wide.to_i128() {
        Some(value) => value,
        None => panic_with_error!(e, VaultError::Overflow),
    }
}

fn extend_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
