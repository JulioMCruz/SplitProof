//! A stand-in for a stock price feed. It speaks SEP-40 and quotes one share, like real equity feeds
//! do, but its owner types the prices in. For tests and the demo only.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, vec, Address, Env, Symbol, Vec};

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
#[derive(Clone)]
enum Key {
    Owner,
    Assets,
    Price(Asset),
}

#[contract]
pub struct DemoFeed;

#[contractimpl]
impl DemoFeed {
    pub fn __constructor(e: Env, owner: Address) {
        e.storage().instance().set(&Key::Owner, &owner);
        e.storage()
            .instance()
            .set(&Key::Assets, &Vec::<Asset>::new(&e));
    }

    /// Publish a price for one share, stamped with the current time. Owner only.
    pub fn set_price(e: Env, asset: Asset, price: i128) {
        let owner: Address = e.storage().instance().get(&Key::Owner).unwrap();
        owner.require_auth();
        let mut assets = Self::assets(e.clone());
        if !assets.contains(&asset) {
            assets.push_back(asset.clone());
            e.storage().instance().set(&Key::Assets, &assets);
        }
        let data = PriceData {
            price,
            timestamp: e.ledger().timestamp(),
        };
        e.storage().persistent().set(&Key::Price(asset), &data);
    }

    pub fn base(e: Env) -> Asset {
        Asset::Other(Symbol::new(&e, "USD"))
    }

    pub fn assets(e: Env) -> Vec<Asset> {
        e.storage().instance().get(&Key::Assets).unwrap()
    }

    pub fn decimals(_e: Env) -> u32 {
        7
    }

    pub fn resolution(_e: Env) -> u32 {
        1
    }

    /// This feed only remembers the latest price.
    pub fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        Self::lastprice(e, asset).filter(|p| p.timestamp == timestamp)
    }

    pub fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        Self::lastprice(e.clone(), asset).map(|p| vec![&e, p])
    }

    pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        e.storage().persistent().get(&Key::Price(asset))
    }
}
