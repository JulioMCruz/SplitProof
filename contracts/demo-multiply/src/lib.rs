//! Two careful ways to price a stock token without SplitProof. Both multiply the latest price of a
//! share by the latest share count, and give nothing when the count was not confirmed for a day. With
//! a limit, it is also a price guard: it gives nothing while the value is further than that from the
//! last one it gave. For the demo only.
#![no_std]

use soroban_sdk::{contract, contractclient, contractimpl, contracttype, Address, Env, Symbol};

const ONE: i128 = 1_000_000_000_000_000_000;
const DAY: u64 = 86_400;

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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareInfo {
    pub multiplier: i128,
    pub action_id: u32,
    pub effective_at: u64,
    pub next_action_id: u32,
    pub next_multiplier: i128,
    pub next_effective_at: u64,
    pub checked_at: u64,
}

#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

#[contractclient(name = "RegistryClient")]
pub trait Registry {
    fn share_info_of(e: Env, token: Address) -> ShareInfo;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Feed,
    Registry,
    /// The stock token, and what the feed calls its share.
    Stock,
    /// How far the value may jump at once, in basis points. Zero is no limit.
    Limit,
    /// The last value given.
    Last,
}

#[contract]
pub struct DemoMultiply;

#[contractimpl]
impl DemoMultiply {
    pub fn __constructor(
        e: Env,
        feed: Address,
        registry: Address,
        token: Address,
        share: Asset,
        limit_bps: u32,
    ) {
        let store = e.storage().instance();
        store.set(&Key::Feed, &feed);
        store.set(&Key::Registry, &registry);
        store.set(&Key::Stock, &(token, share));
        store.set(&Key::Limit, &limit_bps);
    }

    pub fn decimals(e: Env) -> u32 {
        feed(&e).decimals()
    }

    pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        let store = e.storage().instance();
        let (token, share): (Address, Asset) = store.get(&Key::Stock).unwrap();
        if asset != Asset::Stellar(token.clone()) {
            return feed(&e).lastprice(&asset);
        }
        let registry: Address = store.get(&Key::Registry).unwrap();
        let info = RegistryClient::new(&e, &registry).share_info_of(&token);
        if info.checked_at + DAY < e.ledger().timestamp() {
            return None;
        }
        let price = feed(&e).lastprice(&share)?;
        let value = price.price * info.multiplier / ONE;
        let limit: u32 = store.get(&Key::Limit).unwrap();
        if limit > 0 {
            let last = store.get(&Key::Last).unwrap_or(value);
            if (value - last).abs() * 10_000 > last * limit as i128 {
                return None;
            }
            store.set(&Key::Last, &value);
        }
        Some(PriceData {
            price: value,
            timestamp: price.timestamp,
        })
    }
}

fn feed(e: &Env) -> FeedClient<'_> {
    let address: Address = e.storage().instance().get(&Key::Feed).unwrap();
    FeedClient::new(e, &address)
}
