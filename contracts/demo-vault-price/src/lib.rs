//! The usual price of a vault's token, without SplitProof: the value of a share, times the shares in a
//! token. It never waits, so when a dividend leaves the value of the shares and is still on its way, the
//! token looks cheaper than it is. For the demo and the tests only.
#![no_std]

use soroban_sdk::{contract, contractclient, contractimpl, contracttype, Address, Env, Symbol};

/// One share per token, with 18 decimals.
const ONE: i128 = 1_000_000_000_000_000_000;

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

#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn share_info(e: Env) -> ShareInfo;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Feed,
    Vault,
    /// What the feed calls a share of the fund.
    Share,
}

#[contract]
pub struct DemoVaultPrice;

#[contractimpl]
impl DemoVaultPrice {
    pub fn __constructor(e: Env, feed: Address, vault: Address, share: Asset) {
        let store = e.storage().instance();
        store.set(&Key::Feed, &feed);
        store.set(&Key::Vault, &vault);
        store.set(&Key::Share, &share);
    }

    pub fn decimals(e: Env) -> u32 {
        feed(&e).decimals()
    }

    pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
        let store = e.storage().instance();
        let vault: Address = store.get(&Key::Vault).unwrap();
        if asset != Asset::Stellar(vault.clone()) {
            return feed(&e).lastprice(&asset);
        }
        let mut price = feed(&e).lastprice(&store.get(&Key::Share).unwrap())?;
        price.price = price.price * VaultClient::new(&e, &vault).share_info().multiplier / ONE;
        Some(price)
    }
}

fn feed(e: &Env) -> FeedClient<'_> {
    FeedClient::new(e, &e.storage().instance().get(&Key::Feed).unwrap())
}
