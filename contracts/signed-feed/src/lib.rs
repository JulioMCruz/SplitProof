//! A SEP-40 feed for prices that a publisher signs outside the network. Anyone can bring one, and it
//! only counts with the publisher's signature. So whoever pays for a price can deliver it, and nobody
//! has to be trusted to do so.
//!
//! It quotes one share in dollars, with 7 decimals, and remembers the latest price of each stock.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, vec,
    xdr::ToXdr, Address, BytesN, Env, Symbol, Vec,
};

/// Goes first in every signed message, so that nothing else the publisher signs passes for a price.
const KIND: &str = "stock_price_v1";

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

/// A price as the publisher hands it out.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SignedPrice {
    pub asset: Symbol,
    pub price: i128,
    pub timestamp: u64,
    pub signature: BytesN<64>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FeedError {
    /// Zero or less.
    InvalidPrice = 1,
    /// Dated after the current ledger.
    FromTheFuture = 2,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Publisher,
    Assets,
    Price(Symbol),
}

#[contractevent(topics = ["posted"])]
pub struct Posted {
    #[topic]
    pub asset: Symbol,
    pub price: i128,
    pub timestamp: u64,
}

#[contract]
pub struct SignedFeed;

#[contractimpl]
impl SignedFeed {
    /// `publisher` is an Ed25519 public key. It cannot be changed later.
    pub fn __constructor(e: Env, publisher: BytesN<32>) {
        let store = e.storage().instance();
        store.set(&Key::Publisher, &publisher);
        store.set(&Key::Assets, &Vec::<Asset>::new(&e));
    }

    /// Bring signed prices. A wrong signature fails the whole call, and a price that is not newer than
    /// the one already here is skipped. Returns how many were new.
    pub fn post(e: Env, prices: Vec<SignedPrice>) -> u32 {
        let publisher = Self::publisher(e.clone());
        let mut assets = Self::assets(e.clone());
        let (known, mut new) = (assets.len(), 0);
        for signed in prices {
            let SignedPrice {
                asset,
                price,
                timestamp,
                signature,
            } = signed;
            let message = (Symbol::new(&e, KIND), asset.clone(), price, timestamp).to_xdr(&e);
            e.crypto().ed25519_verify(&publisher, &message, &signature);
            if price <= 0 {
                panic_with_error!(&e, FeedError::InvalidPrice);
            }
            if timestamp > e.ledger().timestamp() {
                panic_with_error!(&e, FeedError::FromTheFuture);
            }
            let key = Key::Price(asset.clone());
            let store = e.storage().persistent();
            let last: Option<PriceData> = store.get(&key);
            if last.is_some_and(|last| last.timestamp >= timestamp) {
                continue;
            }
            store.set(&key, &PriceData { price, timestamp });
            store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            let listed = Asset::Other(asset.clone());
            if !assets.contains(&listed) {
                assets.push_back(listed);
            }
            Posted {
                asset,
                price,
                timestamp,
            }
            .publish(&e);
            new += 1;
        }
        if assets.len() > known {
            e.storage().instance().set(&Key::Assets, &assets);
        }
        e.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        new
    }

    pub fn publisher(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::Publisher).unwrap()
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

    /// The publisher reads its sources once a minute.
    pub fn resolution(_e: Env) -> u32 {
        60
    }

    pub fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        Self::lastprice(e, asset).filter(|last| last.timestamp == timestamp)
    }

    pub fn prices(e: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        Self::lastprice(e.clone(), asset).map(|last| vec![&e, last])
    }

    pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        let Asset::Other(asset) = asset else {
            return None;
        };
        e.storage().persistent().get(&Key::Price(asset))
    }
}

#[cfg(test)]
mod test;
