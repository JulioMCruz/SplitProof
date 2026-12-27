//! Splitproof: a SEP-40 price oracle that keeps a tokenized stock correctly priced through stock
//! splits, reverse splits and reinvested dividends.
//!
//! Stock feeds quote one share. Lending pools ask for the price of one token. The two are the same
//! number until the first corporate action, and different ever after. Splitproof sits between them:
//!
//! 1. While nothing is happening it answers `share price x shares per token`.
//! 2. Shortly before an announced action it closes: `lastprice` returns `None`, which a pool such as
//!    Blend already treats as "do not borrow, withdraw or liquidate".
//! 3. After the action it stays closed until anyone calls `reopen`, and `reopen` only works when the
//!    numbers add up: a price published after the action, times the new multiplier, has to land close
//!    to the value of one token just before it.
//!
//! A pool uses it by setting this contract as its oracle. No pool code changes.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, Address, Env, Symbol, Vec, I256,
};

/// One share per token, with 18 decimals.
pub const ONE: i128 = 1_000_000_000_000_000_000;
const BPS: i128 = 10_000;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

// ---- SEP-40 ----

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "FeedClient")]
pub trait PriceFeed {
    fn base(e: Env) -> Asset;
    fn assets(e: Env) -> Vec<Asset>;
    fn decimals(e: Env) -> u32;
    fn resolution(e: Env) -> u32;
    fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

// ---- The part of a share token this oracle reads ----

/// Zeros mean "none".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareInfo {
    /// Shares per token right now, with 18 decimals.
    pub multiplier: i128,
    /// The latest corporate action that took effect, and when.
    pub action_id: u32,
    pub effective_at: u64,
    /// The announced one that has not taken effect yet.
    pub next_action_id: u32,
    pub next_multiplier: i128,
    pub next_effective_at: u64,
}

#[contractclient(name = "ShareClient")]
pub trait Share {
    fn share_info(e: Env) -> ShareInfo;
}

// ---- Splitproof ----

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OracleError {
    NotListed = 1,
    AlreadyListed = 2,
    InvalidRules = 3,
    /// List a token while no corporate action is waiting to take effect.
    ActionPending = 4,
    /// `mark` needs an announced action and an open listing.
    NothingToMark = 5,
    /// `reopen` needs status `Ready`. Read `status` for the reason.
    NotReady = 6,
    /// The guardian has to name the multiplier the token really has.
    WrongMultiplier = 7,
    Overflow = 8,
}

/// Limits for one token. They are fixed when the token is listed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    /// Seconds before an action takes effect when the price stops being served.
    pub close_before: u64,
    /// How far the value of one token may move across an action, in basis points.
    pub max_move_bps: u32,
    /// Oldest price that is still served, in seconds.
    pub max_price_age: u64,
    /// Oldest mark that still counts when the action takes effect, in seconds.
    pub max_mark_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    /// What the feed calls the underlying share.
    pub feed_asset: Asset,
    pub rules: Rules,
    /// Shares per token this oracle has checked, with 18 decimals.
    pub multiplier: i128,
    /// When the last checked action took effect. Older prices belong to the old share count.
    pub since: u64,
}

/// The price of one share just before an action, kept to compare against afterwards.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mark {
    pub action_id: u32,
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    /// Prices are served.
    Open = 0,
    /// An action is about to take effect.
    Closing = 1,
    /// The action took effect and the feed has not published a price since.
    WaitingForPrice = 2,
    /// The numbers add up. Anyone can call `reopen`.
    Ready = 3,
    /// Nobody marked a price before the action, so there is nothing to compare with.
    NoMark = 4,
    /// Price and multiplier do not add up to the value the token had before.
    ValueMoved = 5,
    /// The multiplier changed without an announced action.
    Unannounced = 6,
    /// The feed has no usable price.
    NoPrice = 7,
    /// The token does not answer.
    NoToken = 8,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Guardian,
    Feed,
    Tokens,
    Listing(Address),
    Mark(Address),
}

#[contractevent(topics = ["listed"])]
pub struct Listed {
    #[topic]
    pub token: Address,
    pub multiplier: i128,
}

#[contractevent(topics = ["marked"])]
pub struct Marked {
    #[topic]
    pub token: Address,
    pub action_id: u32,
    pub price: i128,
    pub timestamp: u64,
}

#[contractevent(topics = ["reopened"])]
pub struct Reopened {
    #[topic]
    pub token: Address,
    pub multiplier: i128,
    pub price: i128,
    /// True when the guardian approved it by hand instead of the check passing.
    pub by_guardian: bool,
}

#[contract]
pub struct SplitproofOracle;

#[contractimpl]
impl SplitproofOracle {
    /// `guardian` lists tokens and can approve a multiplier by hand. `feed` is any SEP-40 feed that
    /// quotes one share.
    pub fn __constructor(e: Env, guardian: Address, feed: Address) {
        let store = e.storage().instance();
        store.set(&Key::Guardian, &guardian);
        store.set(&Key::Feed, &feed);
        store.set(&Key::Tokens, &Vec::<Address>::new(&e));
    }

    /// Start pricing a token. Guardian only, once per token.
    pub fn list(e: Env, token: Address, feed_asset: Asset, rules: Rules) {
        require_guardian(&e);
        let key = Key::Listing(token.clone());
        if e.storage().persistent().has(&key) {
            panic_with_error!(&e, OracleError::AlreadyListed);
        }
        if rules.max_move_bps == 0
            || rules.max_move_bps as i128 >= BPS
            || rules.max_price_age == 0
            || rules.max_mark_age == 0
        {
            panic_with_error!(&e, OracleError::InvalidRules);
        }
        let info = ShareClient::new(&e, &token).share_info();
        if info.next_action_id != 0 {
            panic_with_error!(&e, OracleError::ActionPending);
        }
        let listing = Listing {
            feed_asset,
            rules,
            multiplier: info.multiplier,
            since: info.effective_at,
        };
        save_listing(&e, &token, &listing);

        let mut tokens: Vec<Address> = e.storage().instance().get(&Key::Tokens).unwrap();
        tokens.push_back(token.clone());
        e.storage().instance().set(&Key::Tokens, &tokens);
        Listed {
            token,
            multiplier: listing.multiplier,
        }
        .publish(&e);
    }

    /// Record the share price before an announced action. Anyone can call it, as often as they want,
    /// until the listing closes. The latest price wins.
    pub fn mark(e: Env, token: Address) -> Mark {
        let listing = load_listing(&e, &token);
        let view = inspect(&e, &token, &listing);
        let (Status::Open, Some(price)) = (view.status, view.price) else {
            panic_with_error!(&e, OracleError::NothingToMark);
        };
        if view.info.next_action_id == 0 {
            panic_with_error!(&e, OracleError::NothingToMark);
        }
        let mark = Mark {
            action_id: view.info.next_action_id,
            price: price.price,
            timestamp: price.timestamp,
        };
        let key = Key::Mark(token.clone());
        let store = e.storage().persistent();
        store.set(&key, &mark);
        store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Marked {
            token,
            action_id: mark.action_id,
            price: mark.price,
            timestamp: mark.timestamp,
        }
        .publish(&e);
        mark
    }

    /// Serve prices again after an action. Anyone can call it, and it only works when the new price
    /// times the new multiplier is close to the value one token had before.
    pub fn reopen(e: Env, token: Address) -> PriceData {
        let mut listing = load_listing(&e, &token);
        let view = inspect(&e, &token, &listing);
        let (Status::Ready, Some(price)) = (view.status, view.price) else {
            panic_with_error!(&e, OracleError::NotReady);
        };
        listing.multiplier = view.info.multiplier;
        listing.since = view.info.effective_at;
        settle(&e, token, &listing, &price, false)
    }

    /// The way out when the check cannot pass, for example when a stock really did move further than
    /// the limit overnight, or nobody marked a price. Guardian only. The guardian has to name the
    /// multiplier, so approving one number cannot let a different one through.
    pub fn approve(e: Env, token: Address, multiplier: i128) -> PriceData {
        require_guardian(&e);
        let mut listing = load_listing(&e, &token);
        let view = inspect(&e, &token, &listing);
        let price = match (view.status, view.price) {
            (
                Status::Ready | Status::NoMark | Status::ValueMoved | Status::Unannounced,
                Some(price),
            ) => price,
            _ => panic_with_error!(&e, OracleError::NotReady),
        };
        if view.info.multiplier != multiplier || multiplier <= 0 {
            panic_with_error!(&e, OracleError::WrongMultiplier);
        }
        listing.multiplier = multiplier;
        listing.since = listing.since.max(view.info.effective_at);
        settle(&e, token, &listing, &price, true)
    }

    /// Why the price is or is not being served.
    pub fn status(e: Env, token: Address) -> Status {
        inspect(&e, &token, &load_listing(&e, &token)).status
    }

    pub fn listing(e: Env, token: Address) -> Listing {
        load_listing(&e, &token)
    }

    pub fn last_mark(e: Env, token: Address) -> Option<Mark> {
        e.storage().persistent().get(&Key::Mark(token))
    }

    pub fn guardian(e: Env) -> Address {
        e.storage().instance().get(&Key::Guardian).unwrap()
    }

    pub fn feed(e: Env) -> Address {
        e.storage().instance().get(&Key::Feed).unwrap()
    }
}

/// SEP-40. Listed tokens get the price of one token. Everything else goes straight to the feed, so
/// one oracle address serves a whole pool.
#[contractimpl]
impl PriceFeed for SplitproofOracle {
    fn base(e: Env) -> Asset {
        feed(&e).base()
    }

    fn assets(e: Env) -> Vec<Asset> {
        let mut assets = feed(&e).assets();
        let tokens: Vec<Address> = e.storage().instance().get(&Key::Tokens).unwrap();
        for token in tokens {
            let asset = Asset::Stellar(token);
            if !assets.contains(&asset) {
                assets.push_back(asset);
            }
        }
        assets
    }

    fn decimals(e: Env) -> u32 {
        feed(&e).decimals()
    }

    fn resolution(e: Env) -> u32 {
        feed(&e).resolution()
    }

    /// Past prices are only served for the current share count.
    fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Some((listing, view)) = listed(&e, &asset) else {
            return feed(&e).price(&asset, &timestamp);
        };
        if view.status != Status::Open {
            return None;
        }
        let price = feed(&e).price(&listing.feed_asset, &timestamp)?;
        per_token(&e, &listing, &price)
    }

    fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let Some((listing, view)) = listed(&e, &asset) else {
            return feed(&e).prices(&asset, &records);
        };
        if view.status != Status::Open {
            return None;
        }
        let mut out = Vec::new(&e);
        for price in feed(&e).prices(&listing.feed_asset, &records)? {
            if let Some(price) = per_token(&e, &listing, &price) {
                out.push_back(price);
            }
        }
        if out.is_empty() {
            None
        } else {
            Some(out)
        }
    }

    fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        let Some((listing, view)) = listed(&e, &asset) else {
            return feed(&e).lastprice(&asset);
        };
        if view.status != Status::Open {
            return None;
        }
        per_token(&e, &listing, &view.price?)
    }
}

struct View {
    status: Status,
    /// Price of one share, when the feed has a usable one.
    price: Option<PriceData>,
    /// What the token says now, checked or not.
    info: ShareInfo,
}

fn inspect(e: &Env, token: &Address, listing: &Listing) -> View {
    let Ok(Ok(info)) = ShareClient::new(e, token).try_share_info() else {
        return View {
            status: Status::NoToken,
            price: None,
            info: ShareInfo {
                multiplier: 0,
                action_id: 0,
                effective_at: 0,
                next_action_id: 0,
                next_multiplier: 0,
                next_effective_at: 0,
            },
        };
    };
    let price = usable_price(e, listing);
    View {
        status: decide(e, token, listing, &info, price.as_ref()),
        price,
        info,
    }
}

/// Every rule about when a price may be served lives here.
fn decide(
    e: &Env,
    token: &Address,
    listing: &Listing,
    info: &ShareInfo,
    price: Option<&PriceData>,
) -> Status {
    let closes_at = info
        .next_effective_at
        .saturating_sub(listing.rules.close_before);
    if info.next_action_id != 0 && e.ledger().timestamp() >= closes_at {
        return Status::Closing;
    }
    let Some(price) = price else {
        return Status::NoPrice;
    };

    if info.multiplier == listing.multiplier && info.effective_at <= listing.since {
        return if price.timestamp >= listing.since {
            Status::Open
        } else {
            Status::WaitingForPrice
        };
    }

    // The token stands for a different number of shares than the one this oracle checked.
    if info.effective_at <= listing.since {
        return Status::Unannounced;
    }
    if price.timestamp < info.effective_at {
        return Status::WaitingForPrice;
    }
    let mark: Option<Mark> = e.storage().persistent().get(&Key::Mark(token.clone()));
    let Some(mark) = mark.filter(|m| {
        m.action_id == info.action_id
            && m.timestamp.saturating_add(listing.rules.max_mark_age) >= info.effective_at
    }) else {
        return Status::NoMark;
    };

    let before = mul_div(e, mark.price, listing.multiplier, ONE);
    let after = mul_div(e, price.price, info.multiplier, ONE);
    match (before, after) {
        (Some(before), Some(after)) if within(e, before, after, listing.rules.max_move_bps) => {
            Status::Ready
        }
        _ => Status::ValueMoved,
    }
}

fn usable_price(e: &Env, listing: &Listing) -> Option<PriceData> {
    let now = e.ledger().timestamp();
    let Ok(Ok(Some(price))) = feed(e).try_lastprice(&listing.feed_asset) else {
        return None;
    };
    let fresh = price.timestamp <= now && now - price.timestamp <= listing.rules.max_price_age;
    (price.price > 0 && fresh).then_some(price)
}

fn per_token(e: &Env, listing: &Listing, price: &PriceData) -> Option<PriceData> {
    if price.price <= 0 || price.timestamp < listing.since {
        return None;
    }
    let value = mul_div(e, price.price, listing.multiplier, ONE)?;
    (value > 0).then_some(PriceData {
        price: value,
        timestamp: price.timestamp,
    })
}

fn within(e: &Env, before: i128, after: i128, max_move_bps: u32) -> bool {
    if before <= 0 || after <= 0 {
        return false;
    }
    match mul_div(e, before, max_move_bps as i128, BPS) {
        Some(allowed) => before.abs_diff(after) <= allowed as u128,
        None => false,
    }
}

/// `a * b / d`, rounded down. `None` when the result does not fit.
fn mul_div(e: &Env, a: i128, b: i128, d: i128) -> Option<i128> {
    if let Some(product) = a.checked_mul(b) {
        return Some(product / d);
    }
    I256::from_i128(e, a)
        .mul(&I256::from_i128(e, b))
        .div(&I256::from_i128(e, d))
        .to_i128()
}

fn settle(
    e: &Env,
    token: Address,
    listing: &Listing,
    price: &PriceData,
    by_guardian: bool,
) -> PriceData {
    save_listing(e, &token, listing);
    e.storage().persistent().remove(&Key::Mark(token.clone()));
    let Some(price) = per_token(e, listing, price) else {
        panic_with_error!(e, OracleError::Overflow);
    };
    Reopened {
        token,
        multiplier: listing.multiplier,
        price: price.price,
        by_guardian,
    }
    .publish(e);
    price
}

fn feed(e: &Env) -> FeedClient<'_> {
    let address: Address = e.storage().instance().get(&Key::Feed).unwrap();
    FeedClient::new(e, &address)
}

fn listed(e: &Env, asset: &Asset) -> Option<(Listing, View)> {
    let Asset::Stellar(token) = asset else {
        return None;
    };
    let listing: Listing = e.storage().persistent().get(&Key::Listing(token.clone()))?;
    let view = inspect(e, token, &listing);
    Some((listing, view))
}

fn load_listing(e: &Env, token: &Address) -> Listing {
    let key = Key::Listing(token.clone());
    let Some(listing) = e.storage().persistent().get(&key) else {
        panic_with_error!(e, OracleError::NotListed);
    };
    listing
}

fn save_listing(e: &Env, token: &Address, listing: &Listing) {
    let key = Key::Listing(token.clone());
    let store = e.storage().persistent();
    store.set(&key, listing);
    store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    extend_instance(e);
}

fn require_guardian(e: &Env) {
    let guardian: Address = e.storage().instance().get(&Key::Guardian).unwrap();
    guardian.require_auth();
}

fn extend_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
