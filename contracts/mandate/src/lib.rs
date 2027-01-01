//! A testnet-only, reversible Blend administrator for an existing isolated pool.
//! The operator approves one borrower and one ceiling. No public status or upgrade method.
#![no_std]
#[path = "../../qqq-stage/src/parts.rs"]
mod parts;
use parts::blend;
use soroban_sdk::{
    contract, contractimpl, contracttype, vec, xdr::ScErrorType, Address, BytesN, Env, Vec,
};
const TESTNET: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];
const FROZEN: u32 = 4;
#[contracttype]
#[derive(Clone)]
pub struct Mandate {
    pub pool: Address,
    pub operator: Address,
    pub borrower: Address,
    pub asset: Address,
    pub limit: i128,
    pub oracle: Address,
    pub phase: u32, // 0 proposed, 1 active, 2 irrevocably returning
    pub paid: i128,
}
#[contract]
pub struct Gate;
fn state(e: &Env) -> Mandate {
    e.storage().instance().get(&0u32).unwrap()
}
fn save(e: &Env, m: &Mandate) {
    e.storage().instance().set(&0u32, m)
}
fn eligible(m: &Mandate, amount: i128) -> bool {
    m.phase == 1 && amount > 0 && amount <= m.limit && m.paid == 0
}
#[contractimpl]
impl Gate {
    pub fn __constructor(
        e: Env,
        pool: Address,
        operator: Address,
        borrower: Address,
        asset: Address,
        limit: i128,
    ) {
        assert_eq!(e.ledger().network_id(), BytesN::from_array(&e, &TESTNET));
        assert!(operator != borrower && limit > 0);
        let c = blend::Client::new(&e, &pool);
        assert_eq!(c.get_admin(), operator);
        assert!(c.get_reserve_list().contains(&asset));
        let oracle = c.get_config().oracle;
        save(
            &e,
            &Mandate {
                pool,
                operator,
                borrower,
                asset,
                limit,
                oracle,
                phase: 0,
                paid: 0,
            },
        );
    }
    pub fn inspect(e: Env) -> (Address, u32, Address, i128, u32) {
        let m = state(&e);
        let c = blend::Client::new(&e, &m.pool);
        let cfg = c.get_config();
        (c.get_admin(), cfg.status, cfg.oracle, m.paid, m.phase)
    }
    pub fn activate(e: Env) -> (Address, u32, Address, i128, u32) {
        let mut m = state(&e);
        m.operator.require_auth();
        assert_eq!(m.phase, 0);
        let c = blend::Client::new(&e, &m.pool);
        assert_eq!(c.get_admin(), m.operator);
        assert_eq!(c.get_config().status, 0);
        assert_eq!(c.get_config().oracle, m.oracle);
        c.accept_admin();
        c.set_status(&FROZEN);
        m.phase = 1;
        save(&e, &m);
        Self::inspect(e)
    }
    // Only Blend's precise refusal codes count. An arbitrary failure aborts the probe.
    pub fn probe(e: Env) -> Vec<u32> {
        let m = state(&e);
        assert_eq!(m.phase, 1);
        let c = blend::Client::new(&e, &m.pool);
        let me = e.current_contract_address();
        assert_eq!(c.get_admin(), me);
        let before = c.get_reserve(&m.asset).data.d_supply;
        let req = vec![
            &e,
            blend::Request {
                request_type: 4,
                address: m.asset.clone(),
                amount: 10_000_000,
            },
        ];
        let flash = blend::FlashLoan {
            asset: m.asset.clone(),
            contract: me.clone(),
            amount: 10_000_000,
        };
        let mut out = Vec::new(&e);
        for r in [
            c.try_submit(&me, &me, &me, &req),
            c.try_submit_with_allowance(&me, &me, &me, &req),
            c.try_flash_loan(&me, &flash, &Vec::new(&e)),
        ] {
            match r {
                Err(Ok(x)) if x.is_type(ScErrorType::Contract) && x.get_code() == 1206 => {
                    out.push_back(x.get_code())
                }
                _ => panic!("expected frozen pool"),
            }
        }
        match c.try_update_status() {
            Err(Ok(x)) if x.is_type(ScErrorType::Contract) && x.get_code() == 1204 => {
                out.push_back(x.get_code())
            }
            _ => panic!("expected status lock"),
        }
        assert_eq!(c.get_config().status, FROZEN);
        assert_eq!(before, c.get_reserve(&m.asset).data.d_supply);
        out
    }
    // Positive = amount settled, zero = refused. The first partial draw consumes the whole grant.
    pub fn draw(e: Env, amount: i128) -> i128 {
        let mut m = state(&e);
        m.borrower.require_auth();
        if !eligible(&m, amount) {
            return 0;
        }
        let c = blend::Client::new(&e, &m.pool);
        assert_eq!(c.get_admin(), e.current_contract_address());
        assert_eq!(c.get_config().status, FROZEN);
        assert_eq!(c.get_config().oracle, m.oracle);
        let usd = soroban_sdk::token::Client::new(&e, &m.asset);
        let before = usd.balance(&m.borrower);
        m.paid = amount;
        save(&e, &m);
        c.set_status(&0);
        c.submit(
            &m.borrower,
            &m.borrower,
            &m.borrower,
            &vec![
                &e,
                blend::Request {
                    address: m.asset.clone(),
                    request_type: 4,
                    amount,
                },
            ],
        );
        c.set_status(&FROZEN);
        assert_eq!(usd.balance(&m.borrower) - before, amount);
        assert_eq!(c.get_config().status, FROZEN);
        amount
    }
    // The operator must accept on Blend itself and explicitly choose whether to reopen.
    pub fn hand_back(e: Env) -> (Address, u32, Address, i128, u32) {
        let mut m = state(&e);
        m.operator.require_auth();
        assert_eq!(m.phase, 1);
        let c = blend::Client::new(&e, &m.pool);
        assert_eq!(c.get_admin(), e.current_contract_address());
        c.set_status(&FROZEN);
        c.propose_admin(&m.operator);
        m.phase = 2;
        save(&e, &m);
        Self::inspect(e)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    fn grant() -> Mandate {
        let e = Env::default();
        Mandate {
            pool: Address::generate(&e),
            operator: Address::generate(&e),
            borrower: Address::generate(&e),
            asset: Address::generate(&e),
            oracle: Address::generate(&e),
            limit: 534448539,
            paid: 0,
            phase: 1,
        }
    }
    #[test]
    fn exact_ceiling_only_while_active() {
        let mut m = grant();
        for a in [i128::MIN, -1, 0, m.limit + 1, i128::MAX] {
            assert!(!eligible(&m, a))
        }
        assert!(eligible(&m, m.limit));
        for phase in [0, 2, 3] {
            m.phase = phase;
            assert!(!eligible(&m, 1))
        }
    }
    #[test]
    fn partial_payment_exhausts_mandate() {
        let mut m = grant();
        assert!(eligible(&m, 1));
        m.paid = 1;
        assert!(!eligible(&m, m.limit - 1));
    }
}
