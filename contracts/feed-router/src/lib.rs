//! One SEP-40 feed for a whole lending pool. A pool asks a single oracle about every asset in it, and
//! the feed that quotes stocks does not quote the dollars they are lent in. This contract asks another
//! feed about the assets it was told to, and the main feed about everything else.
//!
//! Answers keep the main feed's decimals. Nobody can change where a question goes.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, Address,
    Env, Symbol, Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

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

/// Questions about `asset` go to `feed`, which calls it `name`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Route {
    pub asset: Asset,
    pub feed: Address,
    pub name: Asset,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    /// Prices in dollars and prices in something else cannot be mixed.
    AnotherBase = 1,
    /// Each asset has one route.
    Repeated = 2,
}

#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn base(e: Env) -> Asset;
    fn assets(e: Env) -> Vec<Asset>;
    fn decimals(e: Env) -> u32;
    fn resolution(e: Env) -> u32;
    fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Main,
    Routes,
}

#[contract]
pub struct FeedRouter;

#[contractimpl]
impl FeedRouter {
    pub fn __constructor(e: Env, main: Address, routes: Vec<Route>) {
        let base = FeedClient::new(&e, &main).base();
        for (index, route) in routes.iter().enumerate() {
            if FeedClient::new(&e, &route.feed).base() != base {
                panic_with_error!(&e, RouterError::AnotherBase);
            }
            if routes
                .iter()
                .skip(index + 1)
                .any(|r| r.asset == route.asset)
            {
                panic_with_error!(&e, RouterError::Repeated);
            }
        }
        let store = e.storage().instance();
        store.set(&Key::Main, &main);
        store.set(&Key::Routes, &routes);
        store.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    pub fn routes(e: Env) -> Vec<Route> {
        e.storage().instance().get(&Key::Routes).unwrap()
    }

    pub fn main(e: Env) -> Address {
        e.storage().instance().get(&Key::Main).unwrap()
    }
}

#[contractimpl]
impl Feed for FeedRouter {
    fn base(e: Env) -> Asset {
        main(&e).base()
    }

    fn assets(e: Env) -> Vec<Asset> {
        let mut assets = main(&e).assets();
        for route in FeedRouter::routes(e.clone()) {
            if !assets.contains(&route.asset) {
                assets.push_back(route.asset);
            }
        }
        assets
    }

    fn decimals(e: Env) -> u32 {
        main(&e).decimals()
    }

    fn resolution(e: Env) -> u32 {
        main(&e).resolution()
    }

    fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Some((feed, name)) = route(&e, &asset) else {
            return main(&e).price(&asset, &timestamp);
        };
        same_decimals(&e, &feed, feed.price(&name, &timestamp)?)
    }

    fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let Some((feed, name)) = route(&e, &asset) else {
            return main(&e).prices(&asset, &records);
        };
        let mut out = Vec::new(&e);
        for price in feed.prices(&name, &records)? {
            out.push_back(same_decimals(&e, &feed, price)?);
        }
        Some(out)
    }

    fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        e.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let Some((feed, name)) = route(&e, &asset) else {
            return main(&e).lastprice(&asset);
        };
        same_decimals(&e, &feed, feed.lastprice(&name)?)
    }
}

fn main(e: &Env) -> FeedClient<'_> {
    FeedClient::new(e, &FeedRouter::main(e.clone()))
}

fn route<'a>(e: &'a Env, asset: &Asset) -> Option<(FeedClient<'a>, Asset)> {
    let route = FeedRouter::routes(e.clone())
        .iter()
        .find(|route| route.asset == *asset)?;
    Some((FeedClient::new(e, &route.feed), route.name))
}

/// Rounds down. `None` when the price does not fit.
fn same_decimals(e: &Env, feed: &FeedClient, price: PriceData) -> Option<PriceData> {
    let (ours, theirs) = (main(e).decimals(), feed.decimals());
    let scale = 10i128.checked_pow(ours.abs_diff(theirs))?;
    let scaled = if ours >= theirs {
        price.price.checked_mul(scale)?
    } else {
        price.price / scale
    };
    Some(PriceData {
        price: scaled,
        ..price
    })
}

#[cfg(test)]
mod test;
