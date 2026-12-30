//! SplitProof: a SEP-40 price oracle that keeps a tokenized stock correctly priced through stock
//! splits, reverse splits and reinvested dividends.
//!
//! Stock feeds quote one share. Lending pools ask for the price of one token. A split changes both
//! the price of a share and the number of shares in a token, and one of them always changes first.
//! SplitProof sits between the feed and the pool:
//!
//! 1. While nothing is happening it answers `share price x shares per token`.
//! 2. Shortly before an announced action it closes: `lastprice` returns `None`, which a pool such as
//!    Blend already treats as "do not borrow, withdraw or liquidate".
//! 3. After the action it stays closed until anyone calls `reopen`, and `reopen` only works when the
//!    new price fits the new share count and does not fit the old one.
//!
//! "Fits" means that a token is worth what it was just before the action, give or take
//! `max_move_bps`. So as long as the stock itself moved less than that, a price that still counts the
//! old shares cannot reopen a listing. When a price fits both counts, nobody can tell from the
//! numbers, and the oracle says so (`Ambiguous`) instead of picking one.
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
/// Two values this close count as the same. For a corporate action this small, a mix-up between the
/// old and the new price costs no more than the action itself, so it needs no mark either. Nobody could
/// make one in time: Robinhood writes a reinvested dividend ten minutes before it takes effect. The
/// dividend of a fund in a vault is announced days ahead, so there the value has to show it for a day.
const SAME_BPS: u32 = 200;
/// A fund publishes its value once every business day.
const DAY: u64 = 86_400;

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

// ---- Where the share count comes from ----

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Source {
    /// The token answers `share_info` itself.
    Token,
    /// A contract that keeps the share counts of assets that cannot answer, such as every classic
    /// Stellar asset. See `share-registry`.
    Registry(Address),
    /// The token is a vault that answers `share_info` itself and counts the shares it holds. See
    /// `vault`. Its count can change with no corporate action, when a fund pays its dividend in new
    /// shares or takes shares back.
    Vault,
}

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
    /// When these numbers were last confirmed. A token that keeps its own answers the current time.
    pub checked_at: u64,
}

#[contractclient(name = "TokenClient")]
pub trait ShareToken {
    fn share_info(e: Env) -> ShareInfo;
}

#[contractclient(name = "RegistryClient")]
pub trait ShareRegistry {
    fn share_info_of(e: Env, token: Address) -> ShareInfo;
}

// ---- SplitProof ----

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OracleError {
    NotListed = 1,
    /// `max_move_bps` has to be between 1 and 9999, and `max_mark_age` longer than `close_before`.
    InvalidRules = 2,
    /// `mark` needs an announced action and an open listing.
    NothingToMark = 3,
    /// Read `status` for the reason.
    NotReady = 4,
    /// The token or the feed does not say what the guardian expected.
    Unexpected = 5,
}

/// Limits for one token.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    /// Seconds before an action takes effect when the price stops being served.
    pub close_before: u64,
    /// How far the value of one token may move across an action, in basis points.
    pub max_move_bps: u32,
    /// Oldest price that is still served, in seconds.
    pub max_price_age: u64,
    /// How old the marked price may be when the action takes effect, in seconds, counted from when
    /// the feed published it. Longer than `close_before`.
    pub max_mark_age: u64,
    /// Oldest confirmation of the share count that is still trusted, in seconds. Keep it shorter
    /// than the notice issuers give, or an action can take effect before anyone reports it.
    pub max_count_age: u64,
    /// Seconds after reopening during which a price that fits the old share count is refused.
    pub watch_for: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    /// What the feed calls the underlying share.
    pub feed_asset: Asset,
    pub source: Source,
    pub rules: Rules,
    /// Shares per token this oracle has checked, with 18 decimals.
    pub multiplier: i128,
    /// The last action it has checked.
    pub action_id: u32,
    /// The time of the price it was checked against. Older ones may belong to the old share count.
    pub since: u64,
    /// What it was before the last action this oracle checked.
    pub before: Before,
}

/// One token just before an action. Zeros mean "none".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Before {
    pub multiplier: i128,
    /// The price of one share.
    pub price: i128,
    /// Prices published after this moment are no longer compared with the old share count.
    pub watch_until: u64,
}

const NOTHING_BEFORE: Before = Before {
    multiplier: 0,
    price: 0,
    watch_until: 0,
};

/// What the guardian has verified outside the network before listing a token.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Expected {
    /// Shares per token, with 18 decimals.
    pub multiplier: i128,
    /// What one token is worth, with the feed's decimals. It has to be within 2%.
    pub price: i128,
}

/// The price of one share just before an action, kept to compare against afterwards.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mark {
    pub action_id: u32,
    pub price: i128,
    /// When the feed published it, not when someone called `mark`.
    pub priced_at: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    /// Prices are served.
    Open = 0,
    /// An action is about to take effect.
    Closing = 1,
    /// The action took effect and the feed has not published a price since. Or the vault got its
    /// dividend, and the value of the fund does not show it yet.
    WaitingForPrice = 2,
    /// The numbers add up. Anyone can call `reopen`.
    Ready = 3,
    /// Nobody marked a recent price before the action, so there is nothing to compare with.
    NoMark = 4,
    /// The price does not fit the new share count.
    ValueMoved = 5,
    /// The multiplier changed without an announced action.
    Unannounced = 6,
    /// The feed has no usable price.
    NoPrice = 7,
    /// The share count cannot be read. A vault does not tell it while its fund keeps it frozen.
    NoCount = 8,
    /// Nobody confirmed the share count lately.
    StaleCount = 9,
    /// The price fits the new share count and the old one. Once the action took effect, only the
    /// guardian can tell.
    Ambiguous = 10,
    /// The feed seems to count the new shares already, and the token does not yet.
    NewPrice = 11,
    /// After reopening, the feed went back to a price that fits the old share count, or to the value
    /// that a fund had before its dividend.
    OldPrice = 12,
    /// The registry missed a scheduled confirmation, before the hard age limit.
    MissedReport = 13,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Guardian,
    Feed,
    Tokens,
    Listing(Address),
    Mark(Address),
    Schedule(Address),
}

/// UTC slots are offset + n * period. Reports at the slot qualify.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Schedule {
    pub period: u64,
    pub offset: u64,
    pub grace: u64,
}

#[contractevent(topics = ["schedule"])]
pub struct ScheduleChanged {
    #[topic]
    pub token: Address,
    pub schedule: Option<Schedule>,
}

#[contractevent(topics = ["listed"])]
pub struct Listed {
    #[topic]
    pub token: Address,
    pub multiplier: i128,
    pub price: i128,
}

#[contractevent(topics = ["marked"])]
pub struct Marked {
    #[topic]
    pub token: Address,
    pub action_id: u32,
    pub price: i128,
    pub priced_at: u64,
}

#[contractevent(topics = ["reopened"])]
pub struct Reopened {
    #[topic]
    pub token: Address,
    pub multiplier: i128,
    pub price: i128,
}

#[contractevent(topics = ["guardian_changed"], data_format = "single-value")]
pub struct GuardianChanged {
    pub guardian: Address,
}

#[contract]
pub struct SplitProofOracle;

#[contractimpl]
impl SplitProofOracle {
    /// `guardian` decides which tokens are listed and with which rules. `feed` is any SEP-40 feed that
    /// quotes one share. It cannot be changed later.
    pub fn __constructor(e: Env, guardian: Address, feed: Address) {
        let store = e.storage().instance();
        store.set(&Key::Guardian, &guardian);
        store.set(&Key::Feed, &feed);
        store.set(&Key::Tokens, &Vec::<Address>::new(&e));
    }

    /// Start pricing a token. Guardian only.
    ///
    /// Listing a token again is the way out when `reopen` cannot work: the stock really did move
    /// further than the limit overnight, nobody marked a price, or the feed renamed the stock. The
    /// guardian has to say what the token should be worth, so a wrong number on the network cannot
    /// slip through. While prices are being served, a new value more than 2% away is refused.
    pub fn list(
        e: Env,
        token: Address,
        feed_asset: Asset,
        source: Source,
        rules: Rules,
        expected: Expected,
    ) -> PriceData {
        require_guardian(&e);
        if rules.max_move_bps == 0
            || rules.max_move_bps as i128 >= BPS
            || rules.max_price_age == 0
            || rules.max_count_age == 0
            || rules.max_mark_age <= rules.close_before
        {
            panic_with_error!(&e, OracleError::InvalidRules);
        }
        let Some(info) = read_count(&e, &token, &source) else {
            panic_with_error!(&e, OracleError::NotReady);
        };
        // Every deposit changes the count of a vault a little.
        let count_slack = if source == Source::Vault { SAME_BPS } else { 0 };
        // What the token is worth to a pool right now, if it is already listed, and what the oracle
        // is still watching for.
        let (mut served, mut before) = (None, NOTHING_BEFORE);
        if let Some(old) = listed(&e, &Asset::Stellar(token.clone())) {
            if old.status == Status::Closing {
                panic_with_error!(&e, OracleError::NotReady);
            }
            if let (Status::Open, Some(price)) = (old.status, old.price) {
                served = per_token(&e, &old.listing, &price);
            }
            // Action numbers only mean something next to the source they came from.
            if old.listing.source != source {
                if Self::schedule(e.clone(), token.clone()).is_some() {
                    panic_with_error!(&e, OracleError::InvalidRules);
                }
                drop_mark(&e, &token);
            }
            before = if is_small(&e, old.listing.multiplier, info.multiplier) {
                old.listing.before
            } else {
                let mark = load_mark(&e, &token).filter(|mark| mark.action_id == info.action_id);
                watch(&e, old.listing.multiplier, mark, &rules)
            };
        }
        let mut listing = Listing {
            feed_asset,
            source,
            rules,
            multiplier: info.multiplier,
            action_id: info.action_id,
            since: info.effective_at,
            before,
        };
        // The guardian can say that a price which also fits the old count is right. Then there is
        // nothing left to watch for.
        if inspect(&e, &token, listing.clone()).status == Status::OldPrice {
            listing.before = NOTHING_BEFORE;
        }
        let view = inspect(&e, &token, listing);
        let (Status::Open, Some(price)) = (view.status, view.price) else {
            panic_with_error!(&e, OracleError::NotReady);
        };
        let price = settle(&e, &token, view.listing, &price);
        if !within(&e, expected.multiplier, info.multiplier, count_slack)
            || !within(&e, expected.price, price.price, SAME_BPS)
            || served.is_some_and(|old| !within(&e, old.price, price.price, SAME_BPS))
        {
            panic_with_error!(&e, OracleError::Unexpected);
        }

        let mut tokens: Vec<Address> = e.storage().instance().get(&Key::Tokens).unwrap();
        if !tokens.contains(&token) {
            tokens.push_back(token.clone());
            e.storage().instance().set(&Key::Tokens, &tokens);
        }
        Listed {
            token,
            multiplier: info.multiplier,
            price: price.price,
        }
        .publish(&e);
        price
    }

    /// Registry listings may require a confirmation for every scheduled slot.
    /// A late confirmation covers all prior slots. None restores age-only checks.
    pub fn set_schedule(e: Env, token: Address, schedule: Option<Schedule>) {
        require_guardian(&e);
        let listing = load_listing(&e, &token);
        let key = Key::Schedule(token.clone());
        let store = e.storage().persistent();
        if let Some(ref rule) = schedule {
            if !matches!(listing.source, Source::Registry(_))
                || rule.offset >= rule.period
                || rule.grace >= rule.period
                || rule.period.saturating_add(rule.grace) >= listing.rules.max_count_age
            {
                panic_with_error!(&e, OracleError::InvalidRules);
            }
            store.set(&key, rule);
            store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        } else {
            store.remove(&key);
        }
        extend_instance(&e);
        ScheduleChanged { token, schedule }.publish(&e);
    }

    pub fn schedule(e: Env, token: Address) -> Option<Schedule> {
        e.storage().persistent().get(&Key::Schedule(token))
    }

    /// Hand the guardian's role over. Both have to sign.
    pub fn set_guardian(e: Env, guardian: Address) {
        require_guardian(&e);
        guardian.require_auth();
        e.storage().instance().set(&Key::Guardian, &guardian);
        GuardianChanged { guardian }.publish(&e);
    }

    /// Record the share price before an announced action. Anyone can call it, as often as they want,
    /// until the listing closes. The latest price wins, so the best time is right before that. What
    /// counts is when the feed published the price: marking an old one late does not make it recent.
    pub fn mark(e: Env, token: Address) -> Mark {
        let listing = load_listing(&e, &token);
        let view = inspect(&e, &token, listing.clone());
        let (Status::Open, Some(price), Some(info)) = (view.status, view.price, view.info) else {
            panic_with_error!(&e, OracleError::NothingToMark);
        };
        if info.next_action_id == 0 {
            panic_with_error!(&e, OracleError::NothingToMark);
        }
        // The dividend of a vault that lost shares has to be compared with the ones that are left.
        if view.listing != listing {
            save_listing(&e, &token, &view.listing);
        }
        let mark = Mark {
            action_id: info.next_action_id,
            price: price.price,
            priced_at: price.timestamp,
        };
        let key = Key::Mark(token.clone());
        let store = e.storage().persistent();
        store.set(&key, &mark);
        store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Marked {
            token,
            action_id: mark.action_id,
            price: mark.price,
            priced_at: mark.priced_at,
        }
        .publish(&e);
        mark
    }

    /// Serve prices again after an action. Anyone can call it, and it only works when the new price
    /// fits the new share count and does not fit the old one. After a change of 2% or less, such as a
    /// reinvested dividend, any new price will do. The announced dividend of a vault is stricter: for
    /// a day, only a value that shows it will do.
    ///
    /// A vault that got or lost a few shares does not close its listing. Then this takes them into the
    /// price: up to 2% more with every price that is newer than the last one taken in. A loss goes in
    /// whole, so if the issuer took shares back by mistake and returns them, the price needs several
    /// new ones to climb back.
    pub fn reopen(e: Env, token: Address) -> PriceData {
        let listing = load_listing(&e, &token);
        let counted = listing.multiplier;
        let view = inspect(&e, &token, listing);
        if let Some((multiplier, price)) = moved_shares(&e, &view, counted) {
            let listing = Listing {
                multiplier,
                ..view.listing
            };
            return reopened(&e, token, listing, &price);
        }
        let (Status::Ready, Some(price), Some(info)) = (view.status, view.price, view.info) else {
            panic_with_error!(&e, OracleError::NotReady);
        };
        let mut listing = view.listing;
        // A small change, such as a reinvested dividend, does not end the watch of a recent split. A
        // vault watches every dividend for a day.
        if listing.source == Source::Vault || !is_small(&e, listing.multiplier, info.multiplier) {
            let mark = load_mark(&e, &token);
            listing.before = watch(&e, listing.multiplier, mark, &listing.rules);
        }
        listing.multiplier = info.multiplier;
        listing.action_id = info.action_id;
        drop_mark(&e, &token);
        reopened(&e, token, listing, &price)
    }

    /// Why the price is or is not being served.
    pub fn status(e: Env, token: Address) -> Status {
        inspect(&e, &token, load_listing(&e, &token)).status
    }

    pub fn listing(e: Env, token: Address) -> Listing {
        load_listing(&e, &token)
    }

    pub fn last_mark(e: Env, token: Address) -> Option<Mark> {
        load_mark(&e, &token)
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
impl PriceFeed for SplitProofOracle {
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

    /// Past prices are only served from the moment the current share count was checked.
    fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Some(view) = listed(&e, &asset) else {
            return feed(&e).price(&asset, &timestamp);
        };
        if view.status != Status::Open {
            return None;
        }
        let price = feed(&e).price(&view.listing.feed_asset, &timestamp)?;
        past(&e, &view, &price)
    }

    fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let Some(view) = listed(&e, &asset) else {
            return feed(&e).prices(&asset, &records);
        };
        if view.status != Status::Open {
            return None;
        }
        let mut out = Vec::new(&e);
        for price in feed(&e).prices(&view.listing.feed_asset, &records)? {
            if let Some(price) = past(&e, &view, &price) {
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
        let Some(view) = listed(&e, &asset) else {
            return feed(&e).lastprice(&asset);
        };
        if view.status != Status::Open {
            return None;
        }
        per_token(&e, &view.listing, &view.price?)
    }
}

struct View {
    token: Address,
    listing: Listing,
    status: Status,
    /// Price of one share, when the feed has a usable one.
    price: Option<PriceData>,
    /// The share count as reported now, checked or not. `None` when nobody answers.
    info: Option<ShareInfo>,
}

fn inspect(e: &Env, token: &Address, mut listing: Listing) -> View {
    let (status, price, info) = match read_count(e, token, &listing.source) {
        Some(info) => {
            // Shares that left a vault stop counting at once.
            if follows_holdings(&listing, &info) {
                listing.multiplier = listing.multiplier.min(info.multiplier);
            }
            let price = usable_price(e, &listing);
            let status = decide(e, token, &listing, &info, price.as_ref());
            (status, price, Some(info))
        }
        None => (Status::NoCount, None, None),
    };
    View {
        token: token.clone(),
        listing,
        status,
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
    let (now, rules) = (e.ledger().timestamp(), &listing.rules);
    let closes_at = info.next_effective_at.saturating_sub(rules.close_before);
    if info.next_action_id != 0 && now >= closes_at {
        return Status::Closing;
    }
    if info.checked_at > now || info.checked_at.saturating_add(rules.max_count_age) < now {
        return Status::StaleCount;
    }
    if matches!(listing.source, Source::Registry(_)) {
        if let Some(rule) = e
            .storage()
            .persistent()
            .get::<_, Schedule>(&Key::Schedule(token.clone()))
        {
            // The first slot strictly after this confirmation, anchored to UTC.
            let slot = if info.checked_at < rule.offset {
                rule.offset
            } else {
                info.checked_at
                    .saturating_add(rule.period - (info.checked_at - rule.offset) % rule.period)
            };
            if now >= slot.saturating_add(rule.grace) {
                return Status::MissedReport;
            }
        }
    }
    let Some(price) = price else {
        return Status::NoPrice;
    };

    let same_count = info.multiplier == listing.multiplier && info.effective_at <= listing.since;
    if same_count || follows_holdings(listing, info) {
        if price.timestamp < listing.since {
            return Status::WaitingForPrice;
        }
        return out_of_step(e, token, listing, info, price).unwrap_or(Status::Open);
    }

    // The token stands for a different number of shares than the one this oracle checked.
    if info.effective_at <= listing.since {
        return Status::Unannounced;
    }
    if price.timestamp < info.effective_at {
        return Status::WaitingForPrice;
    }
    let mark = load_mark(e, token).filter(|mark| {
        mark.action_id == info.action_id
            && mark.priced_at.saturating_add(rules.max_mark_age) >= info.effective_at
    });
    let marked = mark.as_ref().map_or(0, |mark| mark.price);
    if listing.source == Source::Vault
        && !shows_dividend(e, info, (marked, listing.multiplier), price)
    {
        return Status::WaitingForPrice;
    }
    // One small change. Two big ones can also add up to almost nothing, and those need their mark. Not
    // in a vault: a dividend only adds shares.
    let only_one = listing.source == Source::Vault || info.action_id == listing.action_id + 1;
    if only_one && is_small(e, listing.multiplier, info.multiplier) {
        return Status::Ready;
    }
    let Some(mark) = mark else {
        return Status::NoMark;
    };

    let before = (mark.price, listing.multiplier);
    let fits = |multiplier| same_value(e, before, (price.price, multiplier), rules.max_move_bps);
    if !fits(info.multiplier) {
        Status::ValueMoved
    } else if fits(listing.multiplier) && !is_small(e, listing.multiplier, info.multiplier) {
        Status::Ambiguous
    } else {
        Status::Ready
    }
}

/// Is this a vault whose count only changed because shares arrived or left? Until somebody calls
/// `reopen`, its price goes by the count that was checked or by the current one, whichever is lower.
fn follows_holdings(listing: &Listing, info: &ShareInfo) -> bool {
    listing.source == Source::Vault && info.action_id == listing.action_id
}

/// Does the value of a fund already show the dividend that its vault got? For a day after its date the
/// value has to be nearer to what the new shares explain than to the one before, which is the marked
/// one. Without a mark nobody knows the one before, so the whole day has to pass. After that day this
/// no longer looks: a fund publishes a new value every business day, and the market can really have
/// moved back by as much. A feed that still repeats the old value then goes unnoticed here.
fn shows_dividend(e: &Env, info: &ShareInfo, before: (i128, i128), price: &PriceData) -> bool {
    let known = before.0 > 0;
    e.ledger().timestamp() >= info.effective_at.saturating_add(DAY)
        || (known && is_nearer(e, before, price.price, info.multiplier))
}

/// The count to take in when the shares of a vault changed with no announced dividend, and the price to
/// do it with. Fewer than the `counted` ones already lower the price, and writing them down keeps a
/// later dividend from hiding the loss. More shares need a price that is newer than the last one taken
/// in, which can still be from before they arrived. More than 2% take several, because nobody announced
/// them.
fn moved_shares(e: &Env, view: &View, counted: i128) -> Option<(i128, PriceData)> {
    let (listing, info) = (&view.listing, view.info.as_ref()?);
    let price = view.price.clone()?;
    if view.status != Status::Open || !follows_holdings(listing, info) {
        return None;
    }
    if listing.multiplier < counted {
        return Some((listing.multiplier, price));
    }
    let new = price.timestamp > listing.since;
    if !new || info.next_action_id != 0 || info.multiplier <= listing.multiplier {
        return None;
    }
    let most = mul_div(e, listing.multiplier, BPS + SAME_BPS as i128, BPS)?;
    Some((info.multiplier.min(most), price))
}

/// Does the price count other shares than the token does? The feed can be early, with a price for the
/// share count that was only announced. Or it can go back to one for the old share count, with a new
/// timestamp.
fn out_of_step(
    e: &Env,
    token: &Address,
    listing: &Listing,
    info: &ShareInfo,
    price: &PriceData,
) -> Option<Status> {
    let (now, next) = (listing.multiplier, info.next_multiplier);
    let fits = |before, multiplier| {
        let limit = listing.rules.max_move_bps;
        same_value(e, before, (price.price, multiplier), limit)
    };
    if info.next_action_id != 0 && !is_small(e, now, next) {
        let mark = load_mark(e, token).filter(|mark| mark.action_id == info.next_action_id);
        if let Some(mark) = mark {
            let before = (mark.price, now);
            // Only a mark that will still count on the day can hold a doubtful price back, so
            // marking weeks ahead does not close a listing for weeks.
            let useful_until = mark.priced_at.saturating_add(listing.rules.max_mark_age);
            let useful = useful_until >= info.next_effective_at;
            match (fits(before, now), fits(before, next)) {
                (false, true) => return Some(Status::NewPrice),
                (true, true) if useful => return Some(Status::Ambiguous),
                (false, false) if useful && is_nearer(e, before, price.price, next) => {
                    return Some(Status::NewPrice)
                }
                _ => {}
            }
        }
    }
    let before = &listing.before;
    let old = before.multiplier;
    let went_back = price.timestamp <= before.watch_until
        && !is_small(e, old, now)
        && fits((before.price, old), old);
    let undone = listing.source == Source::Vault
        && before.price > 0
        && !shows_dividend(e, info, (before.price, old), price);
    (went_back || undone).then_some(Status::OldPrice)
}

/// Is a token worth the same, give or take `max_move_bps`? Each side is a share price and a number
/// of shares per token.
fn same_value(e: &Env, before: (i128, i128), after: (i128, i128), max_move_bps: u32) -> bool {
    let value = |(price, multiplier)| mul_div(e, price, multiplier, ONE);
    match (value(before), value(after)) {
        (Some(before), Some(after)) => within(e, before, after, max_move_bps),
        _ => false,
    }
}

/// Is this price nearer to what the next share count would give than to what the current one does?
/// Nearer as a ratio: half is as far as double.
fn is_nearer(e: &Env, (price, now): (i128, i128), seen: i128, next: i128) -> bool {
    let times = |a, b| I256::from_i128(e, a).mul(&I256::from_i128(e, b));
    let (seen_squared, price_squared) = (times(seen, seen), times(price, price));
    // The two prices to choose from are `price` and `price * now / next`.
    let seen_side = seen_squared.mul(&I256::from_i128(e, next));
    let halfway = price_squared.mul(&I256::from_i128(e, now));
    if next > now {
        seen_side < halfway
    } else {
        seen_side > halfway
    }
}

fn is_small(e: &Env, before: i128, after: i128) -> bool {
    within(e, before, after, SAME_BPS)
}

fn read_count(e: &Env, token: &Address, source: &Source) -> Option<ShareInfo> {
    let answer = match source {
        Source::Token | Source::Vault => TokenClient::new(e, token).try_share_info(),
        Source::Registry(registry) => RegistryClient::new(e, registry).try_share_info_of(token),
    };
    match answer {
        Ok(Ok(info)) => Some(info),
        _ => None,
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

/// A price from before now, unless it counts other shares than the current ones.
fn past(e: &Env, view: &View, price: &PriceData) -> Option<PriceData> {
    let info = view.info.as_ref()?;
    match out_of_step(e, &view.token, &view.listing, info, price) {
        Some(_) => None,
        None => per_token(e, &view.listing, price),
    }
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

/// Save a listing that was just checked against `price`, and return the price of one token.
fn settle(e: &Env, token: &Address, mut listing: Listing, price: &PriceData) -> PriceData {
    listing.since = price.timestamp;
    save_listing(e, token, &listing);
    let Some(price) = per_token(e, &listing, price) else {
        panic_with_error!(e, OracleError::NotReady);
    };
    price
}

/// The same, after `reopen`.
fn reopened(e: &Env, token: Address, listing: Listing, price: &PriceData) -> PriceData {
    let multiplier = listing.multiplier;
    let price = settle(e, &token, listing, price);
    Reopened {
        token,
        multiplier,
        price: price.price,
    }
    .publish(e);
    price
}

fn feed(e: &Env) -> FeedClient<'_> {
    let address: Address = e.storage().instance().get(&Key::Feed).unwrap();
    FeedClient::new(e, &address)
}

fn listed(e: &Env, asset: &Asset) -> Option<View> {
    let Asset::Stellar(token) = asset else {
        return None;
    };
    let listing = e.storage().persistent().get(&Key::Listing(token.clone()))?;
    Some(inspect(e, token, listing))
}

fn load_listing(e: &Env, token: &Address) -> Listing {
    let key = Key::Listing(token.clone());
    let Some(listing) = e.storage().persistent().get(&key) else {
        panic_with_error!(e, OracleError::NotListed);
    };
    listing
}

/// What to keep watching for after an action: the old share count at the marked price.
fn watch(e: &Env, multiplier: i128, mark: Option<Mark>, rules: &Rules) -> Before {
    Before {
        multiplier,
        price: mark.map_or(0, |mark| mark.price),
        watch_until: e.ledger().timestamp().saturating_add(rules.watch_for),
    }
}

fn load_mark(e: &Env, token: &Address) -> Option<Mark> {
    e.storage().persistent().get(&Key::Mark(token.clone()))
}

fn drop_mark(e: &Env, token: &Address) {
    e.storage().persistent().remove(&Key::Mark(token.clone()));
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
