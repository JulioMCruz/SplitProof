//! The calls the stage makes to the contracts it puts together.
#![allow(dead_code)]

use soroban_sdk::{contractclient, contracttype, Address, Env, MuxedAddress, Symbol, Val};

/// Blend v2's lending pool, imported from the contract deployed on Stellar.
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
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ActionKind {
    Split = 0,
    Dividend = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Action {
    pub id: u32,
    pub kind: ActionKind,
    pub num: u32,
    pub den: u32,
    pub before: i128,
    pub after: i128,
    pub effective_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    pub close_before: u64,
    pub max_move_bps: u32,
    pub max_price_age: u64,
    pub max_mark_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Expected {
    pub multiplier: i128,
    pub price: i128,
}

#[contractclient(name = "TokenClient")]
pub trait Token {
    fn mint(e: Env, to: MuxedAddress, amount: i128);
    fn balance(e: Env, id: Address) -> i128;
    fn announce(e: Env, kind: ActionKind, num: u32, den: u32, effective_at: u64) -> Action;
    fn multiplier(e: Env) -> i128;
    fn last_action(e: Env) -> Option<Action>;
    fn next_action(e: Env) -> Option<Action>;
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
        rules: Rules,
        expected: Expected,
    ) -> PriceData;
    fn mark(e: Env, token: Address) -> Val;
    fn status(e: Env, token: Address) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}
