//! Testnet-only pool administrator. Credit stays disabled outside one atomic call.
//! The controlled token fixtures are the same as the earlier SPY comparison.
#![no_std]
#[path = "../../qqq-stage/src/parts.rs"]
mod parts;
use parts::{
    blend, Asset, Count, DollarClient, Expected, FeedClient, OracleClient, RegistryClient, Report,
    Rules, Source,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, contracttype, vec, Address, Bytes, BytesN, ContractExecutable, Env,
    IntoVal, String, Symbol, Val, Vec,
};
#[cfg(feature = "joint")]
mod joint;
const UNIT: i128 = 10_000_000;
const ONE: i128 = 1_000_000_000_000_000_000;
const TESTNET: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];
const KEY: [u8; 32] = [
    0x68, 0x45, 0x56, 0x06, 0x0b, 0x5f, 0x4f, 0xcd, 0x66, 0xe0, 0x5e, 0x1c, 0x24, 0x67, 0x34, 0x98,
    0x1f, 0x39, 0x43, 0x38, 0x43, 0xfd, 0x09, 0x44, 0xc9, 0xdc, 0xc2, 0xee, 0x73, 0x9d, 0x1a, 0x6f,
];
#[contracttype]
#[derive(Clone)]
pub struct Parts {
    pub owner: Address,
    pub east: BytesN<32>,
    pub west: BytesN<32>,
    pub backstop: Address,
    pub feed: BytesN<32>,
    pub pool: BytesN<32>,
    pub oracle: BytesN<32>,
    pub dollar: BytesN<32>,
    pub registry: BytesN<32>,
}
#[contracttype]
#[derive(Clone)]
pub struct Quote {
    pub at: i128,
    pub time: i128,
    pub share: i128,
    pub bid: i128,
    pub count: i128,
    pub qty: i128,
    pub out: i128,
    pub digest: BytesN<32>,
}
#[contracttype]
#[derive(Clone)]
pub struct Scene {
    pub pool: Address,
    pub oracle: Address,
    pub usd: Address,
    pub stock: Address,
    pub quote: Quote,
    pub feed: Address,
}
#[contracttype]
#[derive(Clone)]

pub struct Vote {
    pub slot: u32,
    pub sig: BytesN<64>,
}
#[contracttype]
#[derive(Clone)]
pub struct Receipt {
    pub result: Symbol,
    pub before: i128,
    pub after: i128,
    pub limit: i128,
    pub amount: i128,
    pub user: Address,
    pub status: u32,
    pub at: i128,
}
use soroban_sdk::xdr::{ScErrorType, ToXdr};
const LOCKED: u32 = 4;
const DEPOSIT: i128 = 800_000;
fn valid(q: &Quote, t: i128) -> bool {
    if !(q.at <= t
        && t - q.at < 60
        && q.time <= t
        && t - q.time < 300
        && q.out > 0
        && q.count > 0
        && q.share > 0
        && q.bid > 0
        && q.qty > 0)
    {
        return false;
    }
    let adjusted = q.share * q.count / ONE;
    let mark = q.qty * q.bid / UNIT;
    (adjusted - q.bid).abs() * 10000 <= q.bid * 25 && (50 * UNIT - 1000..=50 * UNIT).contains(&mark)
}
fn ceiling(q: &Quote) -> i128 {
    // A path may only lower the cap. Blend also enforces its own health check.
    (q.out * 9 / 10).min(35 * UNIT)
}
fn permits(cap: i128, debt: i128, draw: i128) -> bool {
    draw > 0 && debt >= 0 && debt <= cap && draw <= cap - debt
}

fn message(e: &Env, q: &Quote) -> Bytes {
    let mut msg = Bytes::from_slice(e, b"splitproof.cc/testnet/SPY-USDC/50/v1\n");
    for value in [q.at, q.time, q.share, q.bid, q.count, q.qty, q.out] {
        msg.extend_from_slice(&value.to_be_bytes());
    }
    msg.extend_from_slice(&q.digest.to_array());

    msg
}
#[cfg(not(feature = "joint"))]
fn signed_by(e: &Env, q: &Quote, votes: &Vec<Vote>) -> u32 {
    let p: Parts = e.storage().instance().get(&0u32).unwrap();
    let mut mask = 0;
    assert!(votes.len() <= 3);
    for v in votes.iter() {
        let key = match v.slot {
            0 => BytesN::from_array(e, &KEY),
            1 => p.east.clone(),
            2 => p.west.clone(),
            _ => panic!("unknown key"),
        };
        let mut msg = message(e, q);
        if v.slot != 0 {
            // Witnesses sign for this deployment, even if the publisher's report is public.
            msg.append(&e.current_contract_address().to_xdr(e));
        }
        e.crypto().ed25519_verify(&key, &msg, &v.sig);
        mask |= 1u32 << v.slot;
    }
    mask
}
#[cfg(any(test, not(feature = "joint")))]
fn quorum(mask: u32) -> bool {
    matches!(mask, 3 | 5 | 6 | 7)
}
fn total(client: &blend::Client, usd: &Address) -> i128 {
    let d = client.get_reserve(usd).data;
    (d.d_supply * d.d_rate + 999_999_999_999) / 1_000_000_000_000
}
#[contract]
pub struct PoolPolicy;
#[contractimpl]
impl PoolPolicy {
    pub fn __constructor(e: Env, parts: Parts) {
        assert_eq!(e.ledger().network_id(), BytesN::from_array(&e, &TESTNET));
        let primary = BytesN::from_array(&e, &KEY);
        assert!(parts.east != primary && parts.west != primary && parts.east != parts.west);
        e.storage().instance().set(&0u32, &parts);
    }
    pub fn open(e: Env, visitor: Address, q: Quote, sig: BytesN<64>) -> Scene {
        let p = authorize(&e, &visitor);
        assert!(!e.storage().instance().has(&1u32));
        assert!(valid(&q, e.ledger().timestamp() as i128) && q.qty <= DEPOSIT);
        e.crypto()
            .ed25519_verify(&BytesN::from_array(&e, &KEY), &message(&e, &q), &sig);
        let me = e.current_contract_address();
        let deploy = |i: u8| {
            e.deployer()
                .with_current_contract(BytesN::from_array(&e, &[i; 32]))
        };
        let text = |s: &str| String::from_str(&e, s);
        let stock =
            deploy(6).deploy_contract(wasm(&p.dollar), (&me, text("Test SPY"), text("tSPY"), 0u64));
        let share = Asset::Other(Symbol::new(&e, "SPY"));

        let usd = deploy(0).deploy_contract(
            wasm(&p.dollar),
            (&me, text("Test Dollar"), text("tUSD"), 0u64),
        );
        let dollar_feed = deploy(1).deploy_contract(wasm(&p.feed), (&me,));
        FeedClient::new(&e, &dollar_feed).set_price(&Asset::Stellar(usd.clone()), &UNIT);

        FeedClient::new(&e, &dollar_feed).set_price(&share, &q.share);
        let router = dollar_feed;
        let registry = deploy(3).deploy_contract(wasm(&p.registry), (vec![&e, me.clone()], 1u32));
        let count = Count {
            before: q.count,
            after: q.count,
            effective_at: 0,
            origin: text("Signed SPY snapshot"),
        };
        RegistryClient::new(&e, &registry).report(
            &me,
            &vec![
                &e,
                Report {
                    token: stock.clone(),
                    count,
                },
            ],
        );
        let oracle = deploy(4).deploy_contract(wasm(&p.oracle), (&me, &router));
        let price = FeedClient::new(&e, &router).lastprice(&share).unwrap();
        assert_eq!(price.timestamp, e.ledger().timestamp());
        // The oracle accepts ages <= max_price_age. The desk requires age < 300.
        OracleClient::new(&e, &oracle).list(
            &stock,
            &share,
            &Source::Registry(registry.clone()),
            &Rules {
                close_before: 900,
                max_move_bps: 2000,
                max_price_age: 299,
                max_mark_age: 86400,
                max_count_age: 21600,
                watch_for: 86400,
            },
            &Expected {
                multiplier: q.count,
                price: price.price * q.count / ONE,
            },
        );
        let builder = deploy(5);
        let pool = builder.deployed_address();
        let args = (
            &me,
            text("SPY credit policy"),
            &oracle,
            1_000_000u32,
            4u32,
            0i128,
            &p.backstop,
            &p.backstop,
        );
        sign(&e, &pool, "__constructor", args.clone().into_val(&e));
        builder.deploy_contract(wasm(&p.pool), args);
        let client = blend::Client::new(&e, &pool);
        for (index, asset, c, l) in [(0, &stock, 8_000_000, 0), (1, &usd, 0, 10_000_000)] {
            client.queue_set_reserve(asset, &reserve(index, c, l));
            client.set_reserve(asset);
        }
        client.set_status(&0);

        DollarClient::new(&e, &usd).mint(&visitor, &(200 * UNIT));
        client.submit(
            &visitor,
            &visitor,
            &visitor,
            &request(&e, 0, &usd, 200 * UNIT),
        );
        #[cfg(not(feature = "joint"))]
        let participants = [&visitor, &me];
        #[cfg(feature = "joint")]
        let participants = [&visitor];
        for borrower in participants {
            DollarClient::new(&e, &stock).mint(borrower, &DEPOSIT);
            if borrower == &me {
                sign(&e, &stock, "transfer", (&me, &pool, DEPOSIT).into_val(&e));
            }
            client.submit(
                borrower,
                borrower,
                borrower,
                &request(&e, 2, &stock, DEPOSIT),
            );
        }
        client.set_status(&LOCKED);
        let scene = Scene {
            feed: router,
            pool,
            oracle,
            usd,
            stock,
            quote: q,
        };
        e.storage().instance().set(&1u32, &scene);
        scene
    }
}

#[cfg(not(feature = "joint"))]
#[contractimpl]
impl PoolPolicy {
    pub fn attest(e: Env, q: Quote, votes: Vec<Vote>) -> Symbol {
        let mut s: Scene = e.storage().instance().get(&1u32).unwrap();
        let mask = signed_by(&e, &q, &votes);
        let previous: Option<i128> = e.storage().instance().get(&2u32);
        let reason = if !quorum(mask) {
            "NoQuorum"
        } else if previous.is_some_and(|last| q.at <= last) || q.at < s.quote.at {
            "Replay"
        } else if !valid(&q, e.ledger().timestamp() as i128)
            || q.qty > DEPOSIT
            || q.count != s.quote.count
        {
            "Hold"
        } else {
            let feed = FeedClient::new(&e, &s.feed);
            feed.set_price(&Asset::Other(Symbol::new(&e, "SPY")), &q.share);
            feed.set_price(&Asset::Stellar(s.usd.clone()), &UNIT);
            e.storage().instance().set(&2u32, &q.at);
            s.quote = q;
            e.storage().instance().set(&1u32, &s);
            "Accepted"
        };
        Symbol::new(&e, reason)
    }
}

#[contractimpl]
impl PoolPolicy {
    // Exercise real Blend entry points from a collateralized contract. A generic failure
    // cannot count as a refusal. Only the exact Blend status errors are accepted.
    pub fn probe(e: Env) -> Vec<u32> {
        let s: Scene = e.storage().instance().get(&1u32).unwrap();
        let c = blend::Client::new(&e, &s.pool);
        let me = e.current_contract_address();
        let borrow = request(&e, 4, &s.usd, UNIT);
        let flash = blend::FlashLoan {
            contract: me.clone(),
            asset: s.usd.clone(),
            amount: UNIT,
        };
        let before = total(&c, &s.usd);
        let mut codes = Vec::new(&e);
        for r in [
            c.try_submit(&me, &me, &me, &borrow),
            c.try_submit_with_allowance(&me, &me, &me, &borrow),
            c.try_flash_loan(&me, &flash, &Vec::new(&e)),
        ] {
            match r {
                Err(Ok(err)) if err.is_type(ScErrorType::Contract) && err.get_code() == 1206 => {
                    codes.push_back(err.get_code())
                }
                _ => panic!("expected InvalidPoolStatus"),
            }
        }
        match c.try_update_status() {
            Err(Ok(err)) if err.is_type(ScErrorType::Contract) && err.get_code() == 1204 => {
                codes.push_back(err.get_code())
            }
            _ => panic!("expected StatusNotAllowed"),
        }
        assert_eq!(c.get_config().status, LOCKED);
        assert_eq!(total(&c, &s.usd), before);
        codes
    }
    pub fn repay(e: Env, visitor: Address, treasury: bool, amount: i128) -> i128 {
        let user = if treasury {
            authorize(&e, &visitor);
            e.current_contract_address()
        } else {
            visitor.require_auth();
            visitor
        };
        let s: Scene = e.storage().instance().get(&1u32).unwrap();
        let c = blend::Client::new(&e, &s.pool);
        assert!(amount > 0);
        let before = total(&c, &s.usd);
        if treasury {
            sign(
                &e,
                &s.usd,
                "transfer",
                (&user, &s.pool, amount).into_val(&e),
            );
        }
        c.submit(&user, &user, &user, &request(&e, 5, &s.usd, amount));
        let after = total(&c, &s.usd);
        assert!(after < before && c.get_config().status == LOCKED);
        after
    }
}
#[cfg(not(any(feature = "adverse", feature = "joint")))]
#[contractimpl]
impl PoolPolicy {
    pub fn draw(e: Env, visitor: Address, treasury: bool, amount: i128) -> Receipt {
        execute(e, visitor, treasury, amount, 0)
    }
}

// Separate testnet binary. Even the least conservative caller must price
// a 5% execution loss. A caller can only tighten the haircut.
#[cfg(all(feature = "adverse", not(feature = "joint")))]
#[contractimpl]
impl PoolPolicy {
    pub fn draw(e: Env, visitor: Address, treasury: bool, amount: i128, bps: u32) -> Receipt {
        assert!((500..=10000).contains(&bps));
        execute(e, visitor, treasury, amount, bps)
    }
}

fn stressed(q: &Quote, bps: u32) -> i128 {
    let mut sale = q.clone();
    sale.out = q.out * i128::from(10000 - bps) / 10000;
    ceiling(&sale)
}

// Borrowers use their own auth. The fixture treasury can be operated only by the creator.
#[cfg(not(feature = "joint"))]
fn execute(e: Env, visitor: Address, treasury: bool, amount: i128, bps: u32) -> Receipt {
    let user = if treasury {
        authorize(&e, &visitor);
        e.current_contract_address()
    } else {
        visitor.require_auth();
        visitor
    };
    assert!(amount > 0);
    let s: Scene = e.storage().instance().get(&1u32).unwrap();
    let c = blend::Client::new(&e, &s.pool);
    assert_eq!(c.get_config().status, LOCKED);
    let before = total(&c, &s.usd);
    let limit = stressed(&s.quote, bps);
    let result = if !e.storage().instance().has(&2u32) {
        "NoQuorum"
    } else if !valid(&s.quote, e.ledger().timestamp() as i128) {
        "Expired"
    } else if !permits(limit, before, amount) {
        "ExitLimit"
    } else {
        // No caller-supplied asset, destination, batch, callback or alternate pool.
        // Errors roll the entire invocation back including any change of status.
        c.set_status(&0);
        c.submit(&user, &user, &user, &request(&e, 4, &s.usd, amount));
        c.set_status(&LOCKED);
        assert!(total(&c, &s.usd) <= limit);
        "Lent"
    };
    let status = c.get_config().status;
    assert_eq!(status, LOCKED);
    Receipt {
        result: Symbol::new(&e, result),
        before,
        after: total(&c, &s.usd),
        limit,
        amount,
        user,
        status,
        at: s.quote.at,
    }
}

fn authorize(e: &Env, owner: &Address) -> Parts {
    let p: Parts = e.storage().instance().get(&0u32).unwrap();
    assert_eq!(*owner, p.owner);
    owner.require_auth();
    p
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
    fn two_different_slots_required() {
        for mask in 0..8u32 {
            assert_eq!(quorum(mask), mask.count_ones() >= 2);
        }
        assert!(!quorum(2));
        assert!(!quorum(8 | 1));
    }
    fn sample() -> Quote {
        Quote {
            at: 1000,
            time: 990,
            bid: 500 * UNIT,
            share: 500 * UNIT,
            count: ONE,
            qty: UNIT / 10,
            out: 47_778_593,
            digest: BytesN::from_array(&Env::default(), &[0; 32]),
        }
    }
    #[test]
    fn boundary() {
        let mut q = sample();
        assert!(valid(&q, 1059));
        assert!(!valid(&q, 1060));
        assert!(!valid(&q, 999));
        q.time = 700;
        assert!(!valid(&q, 1000));
        q.time = 1000;
        q.count *= 2;
        assert!(!valid(&q, 1000));
        q.count = ONE;
        q.qty += 1;
        assert!(!valid(&q, 1000));
        q.qty -= 1;
        q.out = 0;
        assert!(!valid(&q, 1000));
    }
    #[test]
    fn signed_exit_vectors() {
        let mut q = sample();
        for (out, mild, severe) in [
            (48_147_232, 41_165_883, 40_732_558),
            (47_163_130, 40_324_475, 39_900_007),
        ] {
            q.out = out;
            assert_eq!(stressed(&q, 500), mild);
            assert_eq!(stressed(&q, 600), severe);
            assert!(permits(mild, 0, 4 * UNIT));
            assert_eq!(permits(severe, 0, 4 * UNIT), out == 48_147_232);
            assert!(!permits(mild, 4 * UNIT, UNIT));
            assert_eq!(stressed(&q, 10000), 0);
        }
    }
    #[test]
    fn aggregate() {
        let mut q = sample();
        let cap = ceiling(&q);
        assert_eq!(cap, 43_000_733);
        assert!(permits(cap, 0, 4 * UNIT));
        assert!(!permits(cap, 4 * UNIT, UNIT));
        assert!(!permits(cap, 0, 35 * UNIT));
        assert!(permits(cap, 1, cap - 1));
        assert!(!permits(cap, 0, 0));
        q.out = 500 * UNIT;
        assert_eq!(ceiling(&q), 35 * UNIT);
    }
}
