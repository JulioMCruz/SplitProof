//! Testnet-only Blend credit against one pre-funded buyer. B and C share
//! the exit budget. Each slot is single-use per order, including after repayment.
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

use soroban_sdk::Executable;
pub mod depth {
    soroban_sdk::contractimport!(file = "../../web/public/wasm/joint_depth.wasm");
}
#[contracttype]
#[derive(Clone)]
pub struct Actors {
    pub lender: Address,
    pub maker: Address,
    pub first: Address,
    pub second: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Desk {
    pub people: Actors,
    pub pricing: Address,
    pub pool: Address,
    pub stock: Address,
    pub usd: Address,
    pub feed: Address,
}
#[contracttype]
#[derive(Clone, Default)]
pub struct Bid {
    pub round: u32,
    pub expires: u32,
    pub cut: u32,
    pub budget: i128,
    pub used: i128,   // cumulative principal, never recycled in this order
    pub locked: i128, // cumulative gross allocations, including settled lots
    pub spent: i128,
    pub open: u32,
    pub closed: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct Draw {
    pub code: u32, // 0 paid, 1 inactive, 2 replay, 3 exceeds limit
    pub proposed: i128,
    pub shared: i128,
    pub funded: i128,
    pub limit: i128,
    pub paid: i128,
    pub lot: i128,
    pub order: Bid,
}
#[contracttype]
pub struct Close {
    pub paid: i128,
    pub cost: i128,
    pub stock: i128,
    pub order: Bid,
}
#[contract]
pub struct DeskMarket;

fn desk(e: &Env) -> Desk {
    e.storage().instance().get(&0u32).unwrap()
}
fn bid(e: &Env) -> Bid {
    e.storage().instance().get(&1u32).unwrap()
}
fn save(e: &Env, b: &Bid) {
    e.storage().instance().set(&1u32, b)
}
fn cash(e: &Env, d: &Desk) -> i128 {
    DollarClient::new(e, &d.usd).balance(&e.current_contract_address())
}
fn who(d: &Desk, u: &Address) -> u32 {
    if u == &d.people.first {
        0
    } else {
        assert_eq!(u, &d.people.second);
        1
    }
}
fn mark(e: &Env, d: &Desk) {
    let oracle = FeedClient::new(e, &d.feed);
    oracle.set_price(&Asset::Stellar(d.usd.clone()), &UNIT);
    oracle.set_price(&Asset::Stellar(d.stock.clone()), &UNIT);
}
fn c_room(book: &depth::MarketBook) -> i128 {
    let c = book.positions.get(2).unwrap();
    let ratio = (book.cf * book.lf).min(70_000_000_000_000);
    let value = (c.xlm * book.xlm / book.usd) * ratio / 100_000_000_000_000;
    (value.min(c.quote * 95 / 100 * 9 / 10) - c.debt).max(0)
}
fn verify_program(e: &Env, pricing: &Address) {
    let code: BytesN<32> = e
        .crypto()
        .sha256(&soroban_sdk::Bytes::from_slice(e, depth::WASM))
        .into();
    assert_eq!(pricing.executable(), Some(Executable::Wasm(code)));
}
#[cfg(feature = "recovery")]
mod recovery;
#[contractimpl]
impl DeskMarket {
    pub fn __constructor(
        e: Env,
        people: Actors,
        pricing: Address,
        token: BytesN<32>,
        pool_code: BytesN<32>,
        oracle: BytesN<32>,
        backstop: Address,
    ) {
        verify_program(&e, &pricing);
        assert_eq!(e.ledger().network_id(), BytesN::from_array(&e, &TESTNET));
        let ids = [&people.first, &people.second, &people.maker, &people.lender];
        for i in 0..4 {
            for j in 0..i {
                assert_ne!(ids[i], ids[j]);
            }
        }
        let me = e.current_contract_address();
        let deploy = |i: u8| {
            e.deployer()
                .with_current_contract(BytesN::from_array(&e, &[i; 32]))
        };
        let text = |s: &str| String::from_str(&e, s);
        let stock = deploy(1).deploy_contract(
            wasm(&token),
            (&me, text("Test collateral"), text("tLOT"), 0u64),
        );
        let usd =
            deploy(2).deploy_contract(wasm(&token), (&me, text("Test USD"), text("tUSD"), 0u64));
        let feed = deploy(3).deploy_contract(wasm(&oracle), (&me,));
        let builder = deploy(4);
        let pool = builder.deployed_address();
        let args = (
            &me,
            text("Funded depth"),
            &feed,
            1_000_000u32,
            4u32,
            0i128,
            &backstop,
            &backstop,
        );
        sign(&e, &pool, "__constructor", args.clone().into_val(&e));
        builder.deploy_contract(wasm(&pool_code), args);

        e.storage().instance().set(
            &0u32,
            &Desk {
                people,
                pricing,
                pool,
                stock,
                usd,
                feed,
            },
        );
    }
    pub fn seed(e: Env) -> Desk {
        let a = desk(&e);
        a.people.lender.require_auth();
        let store = e.storage().instance();
        assert!(!store.has(&1u32));
        let c = blend::Client::new(&e, &a.pool);
        for (index, asset, cf, lf) in [(0, &a.stock, 8_000_000, 0), (1, &a.usd, 0, 10_000_000)] {
            c.queue_set_reserve(asset, &reserve(index, cf, lf));
            c.set_reserve(asset);
        }

        mark(&e, &a);
        c.set_status(&0);
        let d = DollarClient::new(&e, &a.usd);
        d.mint(&a.people.lender, &(200 * UNIT));
        d.mint(&a.people.maker, &(100 * UNIT));
        // Test buffers cover the maximum repay instruction and interest.
        d.mint(&a.people.first, &(20 * UNIT));
        d.mint(&a.people.second, &(20 * UNIT));
        c.submit(
            &a.people.lender,
            &a.people.lender,
            &a.people.lender,
            &request(&e, 0, &a.usd, 200 * UNIT),
        );
        c.set_status(&4);

        save(
            &e,
            &Bid {
                closed: true,
                ..Default::default()
            },
        );
        a
    }
    pub fn fund(e: Env, round: u32, budget: i128, cut: u32) -> Bid {
        let d = desk(&e);
        d.people.maker.require_auth();
        #[cfg(feature = "recovery")]
        assert!(round == 1 && budget == 60 * UNIT && cut == 4500);
        let old = bid(&e);
        assert!(old.closed && round == old.round + 1 && (UNIT..=100 * UNIT).contains(&budget));
        assert!((4500..=9900).contains(&cut));
        let b = Bid {
            round,
            budget,
            cut,
            expires: e.ledger().sequence() + 120,
            ..Default::default()
        };
        token::Client::new(&e, &d.usd).transfer(
            &d.people.maker,
            e.current_contract_address(),
            &budget,
        );
        assert!(cash(&e, &d) >= budget);
        save(&e, &b);
        b
    }
    pub fn draw(e: Env, round: u32, user: Address, want: i128, book: depth::MarketBook) -> Draw {
        user.require_auth();
        assert!(want > 0);
        let d = desk(&e);
        let slot = who(&d, &user);
        let mut b = bid(&e);
        #[cfg(feature = "recovery")]
        assert!(slot == 0 && want == 427_500_000);
        let store = e.storage().instance();
        let mut out = Draw {
            code: 1,
            proposed: 0,
            shared: 0,
            funded: 0,
            limit: 0,
            paid: 0,
            lot: 0,
            order: b.clone(),
        };
        if b.closed || round != b.round || e.ledger().sequence() >= b.expires {
            return out;
        }
        if store.has(&(round, slot)) {
            out.code = 2;
            return out;
        }
        // The existing contract validates the complete pinned XDR before C
        // or B can use the result. Neither borrower supplies a limit.
        verify_program(&e, &d.pricing);
        let q = depth::Client::new(&e, &d.pricing).quote_b(&book, &b.cut);
        let capacity = if slot == 0 {
            q.offer
        } else {
            c_room(&book).min(q.group)
        };
        assert!(cash(&e, &d) >= b.budget - b.spent);
        out.proposed = capacity;
        out.shared = (q.group - b.used).max(0);
        out.funded = (b.budget - b.locked) * 855 / 1000;
        out.limit = out.proposed.min(out.shared).min(out.funded);
        if want > out.limit {
            out.code = 3;
            return out;
        }
        // Round the gross bid allocation UP so the net principal is covered.
        let lot = (want * 1000 + 854) / 855;
        b.used += want;
        b.locked += lot;
        b.open += 1;
        assert!(b.locked <= b.budget && b.used <= q.group);
        store.set(&(round, slot), &lot);
        save(&e, &b);
        let c = blend::Client::new(&e, &d.pool);
        mark(&e, &d);
        DollarClient::new(&e, &d.stock).mint(&user, &(lot * 2));
        let mut asks = request(&e, 2, &d.stock, lot * 2);
        asks.append(&request(&e, 4, &d.usd, want));
        let before = c.get_reserve(&d.usd).data.d_supply;
        c.set_status(&0);
        let state = c.submit(&user, &user, &user, &asks);
        c.set_status(&4);
        assert_eq!(
            c.get_reserve(&d.usd).data.d_supply,
            before + state.liabilities.get(1).unwrap()
        );
        out.code = 0;
        out.paid = want;
        out.lot = lot;
        out.order = b;
        out
    }
    /// Borrower-authorized close, either a voluntary payoff or exercise of
    /// the funded sale. Transfer, debt close and collateral delivery are atomic.
    pub fn close(e: Env, round: u32, user: Address, sell: bool) -> Close {
        user.require_auth();
        let d = desk(&e);
        let slot = who(&d, &user);
        let mut b = bid(&e);
        assert!(round == b.round && !b.closed);
        let store = e.storage().instance();
        #[cfg(feature = "recovery")]
        assert!(slot == 0 && !sell);
        let lot: i128 = store.get(&(round, slot)).unwrap();
        assert!(lot > 0);
        store.set(&(round, slot), &0i128);
        b.open -= 1;
        let me = e.current_contract_address();
        let cash_token = token::Client::new(&e, &d.usd);
        let cost = if sell { lot } else { 0 };
        if sell {
            b.spent += lot;
            assert!(b.spent <= b.locked);
            cash_token.transfer(&me, &user, &lot);
        }
        save(&e, &b);
        mark(&e, &d);
        let before = cash_token.balance(&d.pool);
        let c = blend::Client::new(&e, &d.pool);
        let mut asks = request(&e, 5, &d.usd, lot);
        asks.append(&request(&e, 3, &d.stock, lot * 2));
        c.set_status(&0);
        let state = c.submit(&user, &user, &user, &asks);
        c.set_status(&4);
        assert!(state.liabilities.is_empty() && state.collateral.is_empty());
        let paid = cash_token.balance(&d.pool) - before;
        assert!(paid > 0 && paid <= lot);
        let stock = cost * 2;
        if sell {
            token::Client::new(&e, &d.stock).transfer(&user, &d.people.maker, &stock)
        }
        Close {
            paid,
            cost,
            stock,
            order: b,
        }
    }
    pub fn release(e: Env, round: u32) -> (bool, i128, i128) {
        let d = desk(&e);
        d.people.maker.require_auth();
        let mut b = bid(&e);
        #[cfg(feature = "recovery")]
        if e.storage().instance().has(&2u32) {
            return (
                false,
                0,
                blend::Client::new(&e, &d.pool)
                    .get_reserve(&d.usd)
                    .data
                    .d_supply,
            );
        }
        let debt = blend::Client::new(&e, &d.pool)
            .get_reserve(&d.usd)
            .data
            .d_supply;
        if b.closed || b.round != round || b.open != 0 || debt != 0 {
            return (false, 0, debt);
        }
        let refund = b.budget - b.spent;
        b.closed = true;
        save(&e, &b);
        if refund > 0 {
            token::Client::new(&e, &d.usd).transfer(
                &e.current_contract_address(),
                &d.people.maker,
                &refund,
            );
        }
        (true, refund, 0)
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
    extern crate std;
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, Ledger},
        xdr::FromXdr,
        Bytes,
    };
    pub(super) fn setup() -> (Env, Address, Desk, depth::MarketBook) {
        let mut e = Env::default();
        e.set_config(soroban_sdk::testutils::EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.mock_all_auths();
        e.cost_estimate().budget().reset_unlimited();
        e.ledger().set_network_id(TESTNET);
        e.ledger().set_sequence_number(40000);
        e.ledger().set_timestamp(1798752100);
        e.ledger().set_min_persistent_entry_ttl(100000);
        let addr = || Address::generate(&e);
        let actors = Actors {
            lender: addr(),
            maker: addr(),
            first: addr(),
            second: addr(),
        };
        let wasm = |name: &str| {
            std::fs::read(std::format!(
                "{}/../../target/wasm32v1-none/release/{name}.wasm",
                env!("CARGO_MANIFEST_DIR")
            ))
            .unwrap()
        };
        let upload = |bin: &[u8]| {
            e.deployer()
                .upload_contract_wasm(Bytes::from_slice(&e, bin))
        };
        let backstop = e.register(wasm("demo_backstop").as_slice(), ());
        let pricing = e.register(depth::WASM, ());
        let id = e.register(
            DeskMarket,
            (
                &actors,
                &pricing,
                upload(&wasm("share_token")),
                upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
                upload(&wasm("demo_feed")),
                &backstop,
            ),
        );
        let desk = DeskMarketClient::new(&e, &id).seed();
        let book = depth::MarketBook::from_xdr(
            &e,
            &Bytes::from_slice(
                &e,
                include_bytes!("../../committed/tests/fixtures/book.bin"),
            ),
        )
        .unwrap();
        (e, id, desk, book)
    }
    #[cfg(not(feature = "recovery"))]
    #[test]
    fn joint_limit_binds_and_cannot_reopen() {
        let (e, id, d, book) = setup();
        let c = DeskMarketClient::new(&e, &id);
        let b = &d.people.first;
        assert_eq!(c.draw(&1, b, &1, &book).code, 1);
        c.fund(&1, &(70 * UNIT), &4500);
        assert_eq!(c.draw(&1, b, &534448540, &book).code, 3);
        assert_eq!(c.draw(&1, b, &534448539, &book).paid, 534448539);
        assert_eq!(c.draw(&1, b, &1, &book).code, 2);
        let other = c.draw(&1, &d.people.second, &1, &book);
        assert!(other.funded > 0 && other.shared == 0 && other.paid == 0);
        assert!(!c.release(&1).0);
        assert!(c.close(&1, b, &false).paid >= 534448539);
        assert!(c.try_close(&1, b, &true).is_err());
        assert_eq!(c.draw(&1, b, &1, &book).code, 2);
        assert_eq!(c.release(&1), (true, 70 * UNIT, 0));
        assert!(!c.release(&1).0);
    }
    #[cfg(not(feature = "recovery"))]
    #[test]
    fn funded_exit_consumed_exactly_once() {
        let (e, id, d, book) = setup();
        let c = DeskMarketClient::new(&e, &id);
        let b = &d.people.first;
        let second = &d.people.second;
        c.fund(&1, &(60 * UNIT), &4500);
        assert_eq!(c.draw(&1, b, &427500000, &book).lot, 50 * UNIT);
        let rejected = c.draw(&1, second, &(10 * UNIT), &book);
        assert!(rejected.shared > 10 * UNIT && rejected.funded == 85500000 && rejected.code == 3);
        assert_eq!(c.draw(&1, second, &85500001, &book).paid, 0);
        assert_eq!(c.draw(&1, second, &85500000, &book).lot, 10 * UNIT);
        assert_eq!(c.draw(&1, second, &1, &book).code, 2);
        assert_eq!(c.close(&1, b, &true).cost, 50 * UNIT);
        assert!(!c.release(&1).0);
        assert_eq!(c.close(&1, second, &true).cost, 10 * UNIT);
        assert_eq!(c.release(&1), (true, 0, 0));
        assert_eq!(
            DollarClient::new(&e, &d.stock).balance(&d.people.maker),
            120 * UNIT
        );
        assert_eq!(DollarClient::new(&e, &d.usd).balance(&id), 0);
    }
    #[cfg(not(feature = "recovery"))]
    #[test]
    fn changes_expiry_and_round_isolation() {
        let (e, id, d, book) = setup();
        let c = DeskMarketClient::new(&e, &id);
        let b = &d.people.first;
        let second = &d.people.second;
        let bid = c.fund(&1, &(60 * UNIT), &4500);
        let mut changed = book.clone();
        changed.together += 1;
        assert!(c.try_draw(&1, b, &1, &changed).is_err());
        assert!(c.try_draw(&1, &d.people.lender, &1, &book).is_err());
        assert!(c.try_fund(&2, &UNIT, &4500).is_err());
        assert_eq!(c.draw(&1, second, &85500000, &book).lot, 10 * UNIT);
        assert_eq!(c.draw(&1, b, &427500001, &book).paid, 0);
        e.ledger().set_sequence_number(bid.expires);
        assert_eq!(c.draw(&1, b, &1, &book).code, 1);
        assert!(!c.release(&1).0);
        c.close(&1, second, &false);
        assert_eq!(c.release(&1), (true, 60 * UNIT, 0));
        c.fund(&2, &(60 * UNIT), &5500);
        assert_eq!(c.draw(&1, b, &1, &book).code, 1);
        assert_eq!(c.draw(&2, b, &1, &book).limit, 0);
    }
}
