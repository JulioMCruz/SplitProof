//! A fixed, noncustodial SEP-40 consumer. Never accepts a user-supplied quote or calls a pool.
#![no_std]
use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, symbol_short, Address, Env, Symbol,
};

#[contracttype]
#[derive(Clone)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}
#[contracttype]
#[derive(Clone)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum Decision {
    Missing,
    Invalid,
    Expired,
    Observed(i128),
}

fn evaluate(p: Option<PriceData>, now: u64, decimals: u32) -> Decision {
    if decimals != 7 {
        return Decision::Invalid;
    }
    match p {
        None => Decision::Missing,
        Some(q) if q.price <= 0 || q.timestamp == 0 || q.timestamp > now => Decision::Invalid,
        Some(q) if now - q.timestamp >= 300 => Decision::Expired,
        Some(q) => Decision::Observed(q.price),
    }
}

#[contract]
pub struct QuoteConsumer;

#[contractimpl]
impl QuoteConsumer {
    pub fn __constructor(e: Env, oracle: Address, token: Address) {
        e.storage()
            .instance()
            .set(&symbol_short!("pair"), &(oracle, token));
    }
    pub fn pair(e: Env) -> (Address, Address) {
        e.storage().instance().get(&symbol_short!("pair")).unwrap()
    }
    pub fn check(e: Env) -> Decision {
        let (oracle, token) = Self::pair(e.clone());
        let client = OracleClient::new(&e, &oracle);
        let value = client.lastprice(&Asset::Stellar(token));
        evaluate(value, e.ledger().timestamp(), client.decimals())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    #[test]
    fn closed_when_unusable() {
        let read = |timestamp, price, decimals| {
            evaluate(Some(PriceData { price, timestamp }), 400, decimals)
        };
        assert_eq!(read(101, 1, 7), Decision::Observed(1));
        assert_eq!(read(100, 1, 7), Decision::Expired);
        for args in [
            (401, 1, 7),
            (400, 0, 7),
            (400, -1, 7),
            (400, 1, 6),
            (0, 1, 7),
        ] {
            assert_eq!(read(args.0, args.1, args.2), Decision::Invalid);
        }
        assert_eq!(evaluate(None, 400, 7), Decision::Missing);
    }
    #[contract]
    struct Fixture;
    #[contractimpl]
    impl Fixture {
        pub fn decimals(_e: Env) -> u32 {
            7
        }
        pub fn lastprice(_e: Env, _asset: Asset) -> Option<PriceData> {
            Some(PriceData {
                price: 24500000,
                timestamp: 211,
            })
        }
    }
    #[test]
    fn reads_pinned_pair_without_funds() {
        let e = Env::default();
        let oracle = e.register(Fixture, ());
        let asset = Address::generate(&e);
        let id = e.register(QuoteConsumer, (&oracle, &asset));
        let reader = QuoteConsumerClient::new(&e, &id);
        assert_eq!(reader.pair(), (oracle, asset));
        e.ledger().set_timestamp(212);
        assert_eq!(reader.check(), Decision::Observed(24500000));
        e.ledger().set_timestamp(511);
        assert_eq!(reader.check(), Decision::Expired);
    }
}
