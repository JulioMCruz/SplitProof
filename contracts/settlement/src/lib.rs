//! Matched Blend v2 auction experiment. Synthetic assets, a finite bid and a fixed historical
//! quote. Cannot be deployed on public Stellar. One aggregate position per arm.
#![no_std]
#[path = "../../qqq-stage/src/parts.rs"]
mod parts;
use parts::{blend, Asset, DollarClient, FeedClient};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, contracttype, token, vec, Address, BytesN, ContractExecutable, Env,
    IntoVal, String, Symbol, Val, Vec,
};
const UNIT: i128 = 10_000_000;
const TESTNET: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];

// pool-joint.json: exact double quantity and proceeds (7 decimals).
const QTY: i128 = 1_376_988;
const BID: i128 = 48_969_057;
const ASK: i128 = 70_000_000;
fn credit(protected: bool) -> i128 {
    if protected {
        ASK.min(BID * 95 / 100 * 9 / 10)
    } else {
        ASK
    }
}
#[contracttype]
#[derive(Clone)]
pub struct Arm {
    pub user: Address,
    pub stock: Address,
    pub usd: Address,
    pub pool: Address,
    pub feed: Address,
    pub backstop: Address,
    pub principal: i128,
    pub protected: bool,
}
#[contracttype]
pub struct Settlement {
    pub pool: Address,
    pub usd_paid: i128,
    pub seized: i128,
    pub received: i128,
    pub residual: i128,
    pub borrower_shares: i128,
    pub borrower_debt: i128,
    pub backstop_shares: i128,
    pub rate: i128,
    pub cash_before: i128,
    pub cash_after: i128,
    pub filler: Address,
}
#[contract]
pub struct Trial;
fn arm(e: &Env) -> Arm {
    e.storage().instance().get(&0u32).unwrap()
}
fn prices(e: &Env, a: &Arm, price: i128) {
    let f = FeedClient::new(e, &a.feed);
    f.set_price(&Asset::Stellar(a.usd.clone()), &UNIT);
    f.set_price(&Asset::Stellar(a.stock.clone()), &price);
}
#[contractimpl]
impl Trial {
    pub fn __constructor(
        e: Env,
        user: Address,
        token: BytesN<32>,
        pool_code: BytesN<32>,
        oracle: BytesN<32>,
        backstop: Address,
        protected: bool,
    ) {
        assert_eq!(e.ledger().network_id(), BytesN::from_array(&e, &TESTNET));
        let me = e.current_contract_address();
        let deploy = |i: u8| {
            e.deployer()
                .with_current_contract(BytesN::from_array(&e, &[i; 32]))
        };
        let text = |s: &str| String::from_str(&e, s);
        let stock =
            deploy(1).deploy_contract(wasm(&token), (&me, text("Test SPY"), text("tSPY"), 0u64));
        let usd =
            deploy(2).deploy_contract(wasm(&token), (&me, text("Test USD"), text("tUSD"), 0u64));
        let feed = deploy(3).deploy_contract(wasm(&oracle), (&me,));
        let builder = deploy(4);
        let pool = builder.deployed_address();
        let args = (
            &me,
            text("Matched auction"),
            &feed,
            1_000_000u32,
            4u32,
            0i128,
            &backstop,
            &backstop,
        );
        sign(&e, &pool, "__constructor", args.clone().into_val(&e));
        builder.deploy_contract(wasm(&pool_code), args);
        let a = Arm {
            user,
            stock,
            usd,
            pool,
            feed,
            backstop,
            protected,
            principal: credit(protected),
        };
        e.storage().instance().set(&0u32, &a);
    }
    pub fn lend(e: Env) -> Arm {
        let a = arm(&e);
        a.user.require_auth();
        assert!(!e.storage().instance().has(&1u32));
        let me = e.current_contract_address();
        let client = blend::Client::new(&e, &a.pool);
        for (index, asset, c, l) in [(0, &a.stock, 8_000_000, 0), (1, &a.usd, 0, 10_000_000)] {
            client.queue_set_reserve(asset, &reserve(index, c, l));
            client.set_reserve(asset);
        }
        prices(&e, &a, 100 * UNIT * UNIT / QTY);
        client.set_status(&0);
        let dollars = DollarClient::new(&e, &a.usd);
        dollars.mint(&me, &BID);
        dollars.mint(&a.user, &(200 * UNIT));
        DollarClient::new(&e, &a.stock).mint(&a.user, &QTY);
        let mut r = request(&e, 0, &a.usd, 200 * UNIT);
        r.append(&request(&e, 2, &a.stock, QTY));
        r.append(&request(&e, 4, &a.usd, a.principal));
        client.submit(&a.user, &a.user, &a.user, &r);
        assert_eq!(dollars.balance(&a.user), a.principal);
        client.set_status(&4);
        e.storage().instance().set(&1u32, &true);
        a
    }
    pub fn shock(e: Env) -> u32 {
        let a = arm(&e);
        a.user.require_auth();
        assert!(e.storage().instance().has(&1u32) && !e.storage().instance().has(&2u32));
        // Independent synthetic mark of 3.80 per combined lot forces both positions underwater.
        prices(&e, &a, 38_000_000 * UNIT / QTY);
        let c = blend::Client::new(&e, &a.pool);
        c.set_status(&0);
        let auction = c.new_auction(&0, &a.user, &vec![&e, a.usd], &vec![&e, a.stock], &100);
        c.set_status(&4);
        e.storage().instance().set(&2u32, &auction.block);
        auction.block
    }
    pub fn settle(e: Env, filler: Address) -> Settlement {
        let a = arm(&e);
        filler.require_auth();
        assert!(a.user != filler && !e.storage().instance().has(&3u32));
        let block: u32 = e.storage().instance().get(&2u32).unwrap();
        assert!(e.ledger().sequence() > block && e.ledger().sequence() < block + 400);
        let c = blend::Client::new(&e, &a.pool);
        let d = DollarClient::new(&e, &a.usd);
        let s = DollarClient::new(&e, &a.stock);
        let me = e.current_contract_address();
        assert_eq!(s.balance(&filler), 0);
        assert_eq!(d.balance(&filler), 0);
        let cash_before = d.balance(&a.pool);
        // Working capital is distinct from the bid escrow and never credited as proceeds.
        d.mint(&filler, &(10 * UNIT));
        let mut r = request(&e, 6, &a.user, 100);
        r.append(&request(&e, 5, &a.usd, 10 * UNIT));
        r.append(&request(&e, 3, &a.stock, UNIT));
        c.set_status(&0);
        let end = c.submit(&filler, &filler, &me, &r);
        c.set_status(&4);
        assert!(end.liabilities.is_empty() && end.collateral.is_empty());
        let refund = d.balance(&me) - BID;
        let usd_paid = 10 * UNIT - refund;
        let cash_after = d.balance(&a.pool);
        assert_eq!(cash_after - cash_before, usd_paid);
        let seized = s.balance(&me);
        assert!(seized > 0 && seized <= QTY);
        let received = BID * seized / QTY;
        assert!(received >= usd_paid);
        token::Client::new(&e, &a.usd).transfer(&me, &filler, &(received + refund));
        assert_eq!(d.balance(&filler), 10 * UNIT + received - usd_paid);
        assert_eq!(s.balance(&me), seized);
        assert_eq!(d.balance(&me), BID - received);
        let borrower = c.get_positions(&a.user);
        let backstop_shares = c.get_positions(&a.backstop).liabilities.get(1).unwrap_or(0);
        let rate = c.get_reserve(&a.usd).data.d_rate;
        let residual = (backstop_shares * rate + 999_999_999_999) / 1_000_000_000_000;
        let borrower_debt = borrower.liabilities.get(1).unwrap_or(0);
        assert_eq!(borrower_debt, 0);
        e.storage().instance().set(&3u32, &true);
        Settlement {
            pool: a.pool,
            usd_paid,
            seized,
            received,
            residual,
            borrower_shares: borrower.collateral.get(0).unwrap_or(0),
            borrower_debt,
            backstop_shares,
            rate,
            cash_before,
            cash_after,
            filler,
        }
    }
}
fn sign(e: &Env, contract: &Address, function: &str, args: Vec<Val>) {
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: contract.clone(),
                fn_name: Symbol::new(e, function),
                args,
            },
            sub_invocations: vec![e],
        }),
    ]);
}

fn wasm(hash: &BytesN<32>) -> ContractExecutable {
    ContractExecutable::Wasm(hash.clone())
}

fn reserve(index: u32, c_factor: u32, l_factor: u32) -> blend::ReserveConfig {
    blend::ReserveConfig {
        index,
        decimals: 7,
        c_factor,
        l_factor,
        util: 5_000_000,
        max_util: 9_500_000,
        r_base: 1_000,
        r_one: 500_000,
        r_two: 1_000_000,
        r_three: 5_000_000,
        reactivity: 0,
        supply_cap: i64::MAX as i128,
        enabled: true,
    }
}

fn request(e: &Env, request_type: u32, asset: &Address, amount: i128) -> Vec<blend::Request> {
    vec![
        e,
        blend::Request {
            request_type,
            address: asset.clone(),
            amount,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn historical_limit() {
        assert_eq!(credit(false), 70_000_000);
        assert_eq!(credit(true), 41_868_543);
        assert!(credit(true) < BID && credit(false) > BID);
    }
}
