//! The calls the stage makes to the contracts it puts together.
#![allow(dead_code)]

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Val};

/// The lending pool of Blend v2.1, imported from the contract deployed on Stellar.
#[allow(clippy::too_many_arguments)]
pub mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}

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
pub enum Source {
    Token,
    Registry(Address),
    Vault,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    pub close_before: u64,
    pub max_move_bps: u32,
    pub max_price_age: u64,
    pub max_mark_age: u64,
    pub max_count_age: u64,
    pub watch_for: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Expected {
    pub multiplier: i128,
    pub price: i128,
}

#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn set_price(e: Env, asset: Asset, price: i128);
}

#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn list(
        e: Env,
        token: Address,
        feed_asset: Asset,
        source: Source,
        rules: Rules,
        expected: Expected,
    ) -> PriceData;
    fn mark(e: Env, token: Address) -> Val;
    fn status(e: Env, token: Address) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn announce(e: Env, num: u32, den: u32, effective_at: u64) -> Val;
    fn sync(e: Env) -> Val;
    fn total_shares(e: Env) -> i128;
    fn total_supply(e: Env) -> i128;
}
