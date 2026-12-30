//! The calls the stage makes to the contracts it puts together.
#![allow(dead_code)]

use soroban_sdk::{contractclient, contracttype, Address, Env, String, Symbol, Val, Vec};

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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Count {
    pub before: i128,
    pub after: i128,
    pub effective_at: u64,
    pub origin: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    pub token: Address,
    pub count: Count,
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

#[contractclient(name = "DollarClient")]
pub trait Dollar {
    fn mint(e: Env, to: Address, amount: i128);
    fn balance(e: Env, id: Address) -> i128;
}

#[contractclient(name = "RegistryClient")]
pub trait Registry {
    fn report(e: Env, reporter: Address, reports: Vec<Report>);
    fn share_info_of(e: Env, token: Address) -> ShareInfo;
}

#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn set_price(e: Env, asset: Asset, price: i128);
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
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
    #[cfg(feature = "missing-demo")]
    fn set_schedule(e: Env, token: Address, schedule: Option<Schedule>);
    fn status(e: Env, token: Address) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone)]
pub struct Schedule {
    pub period: u64,
    pub offset: u64,
    pub grace: u64,
}
