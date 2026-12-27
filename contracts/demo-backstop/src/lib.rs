//! A stand-in for Blend's backstop, the insurance fund a pool needs before it can lend. It reports a
//! full fund so a real Blend pool can be switched on without locking up BLND. For tests and the demo
//! only.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

const UNIT: i128 = 10_000_000;

/// The fields of Blend v2's `PoolBackstopData`.
#[contracttype]
pub struct PoolBackstopData {
    pub tokens: i128,
    pub shares: i128,
    pub q4w_pct: i128,
    pub blnd: i128,
    pub usdc: i128,
    pub token_spot_price: i128,
}

#[contract]
pub struct DemoBackstop;

#[contractimpl]
impl DemoBackstop {
    pub fn pool_data(_e: Env, _pool: Address) -> PoolBackstopData {
        PoolBackstopData {
            tokens: 50_000 * UNIT,
            shares: 50_000 * UNIT,
            q4w_pct: 0,
            blnd: 500_000 * UNIT,
            usdc: 12_500 * UNIT,
            token_spot_price: UNIT / 2,
        }
    }
}
