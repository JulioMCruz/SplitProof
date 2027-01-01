//! Two independent borrowers and one maker-funded order. Stellar testnet fixtures only.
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

use soroban_sdk::xdr::ToXdr;
const LOT: i128 = 688_494;
const RATE: i128 = 1_000_000_000_000;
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
pub struct Terms {
    pub stage: Address,
    pub pool: Address,
    pub backstop: Address,
    pub people: Actors,
    pub stock: Address,
    pub usd: Address,
    pub feed: Address,
    pub protected: bool,
    pub budget: i128,
    pub quantity: i128,
    pub expires: u32,
}
#[contracttype]
pub struct Vote {
    pub key: BytesN<32>,
    pub sig: BytesN<64>,
}
#[contracttype]
pub struct Loan {
    pub user: Address,
    pub paid: i128,
    pub cap: i128,
    pub prior: i128,
    pub debt: i128,
    pub shares: i128,
    pub rate: i128,
}
#[contracttype]
pub struct Fill {
    pub user: Address,
    pub pool: Address,
    pub liquidator: Address,
    pub cash: i128,
    pub received: i128,
    pub sold: i128,
    pub returned: i128,
    pub reserved: i128,
    pub moved: i128,
    pub backstop: i128,
    pub rate: i128,
    pub remaining: i128,
}
#[contract]
pub struct Market;
fn get(e: &Env) -> Terms {
    e.storage().instance().get(&0u32).unwrap()
}
fn prices(e: &Env, a: &Terms, value: i128) {
    let f = FeedClient::new(e, &a.feed);
    f.set_price(&Asset::Stellar(a.usd.clone()), &UNIT);
    f.set_price(&Asset::Stellar(a.stock.clone()), &(value * UNIT / LOT));
}
fn ceiling(b: i128) -> i128 {
    b * 95 / 100 * 9 / 10
}
fn debt(n: i128, rate: i128) -> i128 {
    (n * rate + RATE - 1) / RATE
}
fn slot(a: &Terms, user: &Address) -> u32 {
    if user == &a.people.first {
        10
    } else {
        assert_eq!(user, &a.people.second);
        20
    }
}
fn runway(e: &Env) -> u32 {
    if e.storage().instance().has(&5u32) {
        10
    } else {
        450
    }
}
fn open(e: &Env) -> u32 {
    let store = e.storage().instance();
    let mut n = 0;
    for k in [10u32, 20u32] {
        if store.has(&k) && !store.has(&(k + 2)) {
            n += 1;
        }
    }
    n
}
fn cash(e: &Env, a: &Terms) -> i128 {
    DollarClient::new(e, &a.usd).balance(&a.stage)
}
#[contractimpl]
impl Market {
    pub fn __constructor(
        e: Env,
        people: Actors,
        token: BytesN<32>,
        pool_code: BytesN<32>,
        oracle: BytesN<32>,
        backstop: Address,
        protected: bool,
    ) {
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
        let stock =
            deploy(1).deploy_contract(wasm(&token), (&me, text("Test SPY"), text("tSPY"), 0u64));
        let usd =
            deploy(2).deploy_contract(wasm(&token), (&me, text("Test USD"), text("tUSD"), 0u64));
        let feed = deploy(3).deploy_contract(wasm(&oracle), (&me,));
        let builder = deploy(4);
        let pool = builder.deployed_address();
        let args = (
            &me,
            text("Commitment trial"),
            &feed,
            1_000_000u32,
            4u32,
            0i128,
            &backstop,
            &backstop,
        );
        sign(&e, &pool, "__constructor", args.clone().into_val(&e));
        builder.deploy_contract(wasm(&pool_code), args);

        let a = Terms {
            stage: me,
            pool,
            people,
            backstop,
            stock,
            usd,
            feed,
            protected,
            budget: 0,
            quantity: 2 * LOT,
            expires: 0,
        };
        e.storage().instance().set(&0u32, &a);
    }
    /// Issue test balances once. The lender supplies dollars, the maker alone can place a bid.
    pub fn seed(e: Env) -> Terms {
        let a = get(&e);
        a.people.lender.require_auth();
        let store = e.storage().instance();
        assert!(!store.has(&1u32));
        let c = blend::Client::new(&e, &a.pool);
        for (index, asset, cf, lf) in [(0, &a.stock, 8_000_000, 0), (1, &a.usd, 0, 10_000_000)] {
            c.queue_set_reserve(asset, &reserve(index, cf, lf));
            c.set_reserve(asset);
        }
        prices(&e, &a, 50 * UNIT);
        c.set_status(&0);
        let d = DollarClient::new(&e, &a.usd);
        d.mint(&a.people.lender, &(200 * UNIT));
        d.mint(&a.people.maker, &(20 * UNIT));
        // Separate test balances to pay accrued interest on voluntary exits.
        d.mint(&a.people.first, &UNIT);
        d.mint(&a.people.second, &UNIT);
        c.submit(
            &a.people.lender,
            &a.people.lender,
            &a.people.lender,
            &request(&e, 0, &a.usd, 200 * UNIT),
        );
        c.set_status(&4);
        store.set(&1u32, &true);
        a
    }
    /// The maker chooses the executable amount, funds it now, and cannot recall it early.
    pub fn post(e: Env, budget: i128, duration: u32) -> Terms {
        let mut a = get(&e);
        a.people.maker.require_auth();
        let store = e.storage().instance();
        assert!(store.has(&1u32) && a.budget == 0 && (UNIT..=20 * UNIT).contains(&budget));
        // Short testnet clock for the expiry drill. It changes only admission timing.
        if duration == 36 && a.protected {
            store.set(&5u32, &true);
        } else {
            assert!((600..=1200).contains(&duration));
        }
        token::Client::new(&e, &a.usd).transfer(&a.people.maker, &a.stage, &budget);
        a.budget = budget;
        a.expires = e.ledger().sequence() + duration;
        assert_eq!(cash(&e, &a), budget);
        store.set(&0u32, &a);
        a
    }
    /// The same maker extends the existing escrow. Changing the expiry invalidates
    /// certification immediately. A fresh quorum must sign before another draw.
    pub fn renew(e: Env, until: u32) -> Terms {
        let mut a = get(&e);
        a.people.maker.require_auth();
        let store = e.storage().instance();
        let now = e.ledger().sequence();
        assert!(a.protected && a.budget > 0 && now < a.expires);
        let minimum = if store.has(&5u32) { 36 } else { 600 };
        assert!(until > a.expires && (minimum..=1200).contains(&(until - now)));
        assert!(!store.has(&4u32) && !store.has(&11u32) && !store.has(&21u32));
        assert!(!store.has(&12u32) && !store.has(&22u32) && cash(&e, &a) >= a.budget);
        a.expires = until;
        store.remove(&2u32);
        store.set(&0u32, &a);
        a
    }
    /// Deadline for new risk only. Settlement remains available afterwards.
    pub fn terms(e: Env) -> Terms {
        let a = get(&e);
        assert!(
            !e.storage().instance().has(&4u32)
                && !e.storage().instance().has(&11u32)
                && !e.storage().instance().has(&21u32)
                && a.budget > 0
                && e.ledger().sequence() + runway(&e) < a.expires
                && cash(&e, &a) >= a.budget
        );
        a
    }
    /// One enrollment per term. The lender trusts the origin of the two public keys.
    /// Both signatures must bind the same funded stage, assets, borrowers, quantity and expiry.
    pub fn certify(e: Env, left: Vote, right: Vote) -> i128 {
        let a = Self::terms(e.clone());
        a.people.lender.require_auth();
        let store = e.storage().instance();
        assert!(a.protected && !store.has(&2u32) && left.key != right.key);
        let msg = a.clone().to_xdr(&e);
        for v in [&left, &right] {
            e.crypto().ed25519_verify(&v.key, &msg, &v.sig);
        }
        let amount = ceiling(a.budget);
        store.set(&2u32, &amount);
        amount
    }
    #[cfg(not(feature = "ticket"))]
    pub fn draw(e: Env, user: Address, want: i128) -> Loan {
        user.require_auth();
        Self::lend(e, user, want)
    }
    fn lend(e: Env, user: Address, want: i128) -> Loan {
        let a = Self::terms(e.clone());
        let k = slot(&a, &user);
        let store = e.storage().instance();
        assert!(want > 0 && want <= 35_000_000 && !store.has(&k));
        let c = blend::Client::new(&e, &a.pool);
        prices(&e, &a, 50 * UNIT);
        let r = c.get_reserve(&a.usd).data;
        let prior = debt(r.d_supply, r.d_rate);
        let cap = if a.protected {
            store.get::<_, i128>(&2u32).unwrap()
        } else {
            70_000_010
        };
        // Reserve half the lot budget per borrower. Leave one unit for debt-share rounding.
        let paid = if a.protected {
            want.min(cap / 2 - 1).min(cap - prior - 1)
        } else {
            want
        };
        assert!(paid > 0);
        DollarClient::new(&e, &a.stock).mint(&user, &LOT);
        let mut asks = request(&e, 2, &a.stock, LOT);
        asks.append(&request(&e, 4, &a.usd, paid));
        c.set_status(&0);
        let state = c.submit(&user, &user, &user, &asks);
        c.set_status(&4);
        let after = c.get_reserve(&a.usd).data;
        let shares = state.liabilities.get(1).unwrap();
        let owed = debt(after.d_supply, after.d_rate);
        assert!(owed <= cap && after.d_supply == r.d_supply + shares);
        store.set(&k, &shares);
        Loan {
            user,
            paid,
            prior,
            cap,
            debt: owed,
            shares,
            rate: after.d_rate,
        }
    }
    /// Close a slot before its auction even if the order has expired. Blend refunds
    /// the unused portion of the user's authorized maximum to that same account.
    pub fn repay(e: Env, user: Address, maximum: i128) -> i128 {
        user.require_auth();
        let a = get(&e);
        let k = slot(&a, &user);
        let store = e.storage().instance();
        #[cfg(not(feature = "rescue"))]
        assert!(maximum > 0 && store.has(&k) && !store.has(&(k + 1)) && !store.has(&(k + 2)));
        #[cfg(feature = "rescue")]
        assert!(maximum > 0 && store.has(&k) && !store.has(&(k + 2)));
        let c = blend::Client::new(&e, &a.pool);
        let d = DollarClient::new(&e, &a.usd);
        let before = d.balance(&a.pool);
        let mut r = request(&e, 5, &a.usd, maximum);
        // An unfilled auction need not strand a solvent borrower. Blend request 9
        // cancels the caller's liquidation in the SAME submit as full repayment.
        // The transaction rolls back if debt remains or any transfer fails.
        #[cfg(feature = "rescue")]
        if store.has(&(k + 1)) {
            r.append(&request(&e, 9, &user, 0));
        }
        r.append(&request(&e, 3, &a.stock, UNIT));
        c.set_status(&0);
        let end = c.submit(&user, &user, &user, &r);
        c.set_status(&4);
        assert!(end.liabilities.is_empty() && end.collateral.is_empty());
        let paid = d.balance(&a.pool) - before;
        assert!(paid > 0 && paid <= maximum);
        store.set(&(k + 2), &true);
        paid
    }
    pub fn start(e: Env, user: Address) -> u32 {
        let a = get(&e);
        a.people.lender.require_auth();
        let store = e.storage().instance();
        let k = slot(&a, &user) + 1;
        assert!(store.has(&(k - 1)) && !store.has(&k) && !store.has(&(k + 1)));
        // A single outstanding loan can unwind once the admission window closes.
        assert!(
            (store.has(&10u32) && store.has(&20u32))
                || e.ledger().sequence() + runway(&e) >= a.expires
        );
        prices(&e, &a, 19_000_000);
        let c = blend::Client::new(&e, &a.pool);
        c.set_status(&0);
        let auction = c.new_auction(&0, &user, &vec![&e, a.usd], &vec![&e, a.stock], &100);
        c.set_status(&4);
        store.set(&k, &auction.block);
        auction.block
    }
    /// Fill and deliver the stock to the bidder in the same transaction. Never recycle the bid.
    pub fn fill(e: Env, user: Address, liquidator: Address) -> Fill {
        let a = get(&e);
        liquidator.require_auth();
        let store = e.storage().instance();
        let k = slot(&a, &user);
        let block = store.get::<_, u32>(&(k + 1)).unwrap();
        let now = e.ledger().sequence();
        assert!(!store.has(&(k + 2)) && now > block && now < block + 400);
        for addr in [
            &a.people.first,
            &a.people.second,
            &a.people.maker,
            &a.people.lender,
        ] {
            assert_ne!(addr, &liquidator);
        }
        let c = blend::Client::new(&e, &a.pool);
        let d = DollarClient::new(&e, &a.usd);
        let s = DollarClient::new(&e, &a.stock);
        let before = cash(&e, &a);
        let pool_cash = d.balance(&a.pool);
        let held = s.balance(&a.stage);
        let maker_stock = s.balance(&a.people.maker);
        let prior = c.get_positions(&a.backstop).liabilities.get(1).unwrap_or(0);
        let working = 10 * UNIT;
        let starting = d.balance(&liquidator);
        // A test-only faucet supplies working capital. It never funds the order or the pool.
        d.mint(&liquidator, &working);
        let mut r = request(&e, 6, &user, 100);
        r.append(&request(&e, 5, &a.usd, working));
        r.append(&request(&e, 3, &a.stock, UNIT));
        c.set_status(&0);
        let end = c.submit(&liquidator, &liquidator, &a.stage, &r);
        c.set_status(&4);
        assert!(end.liabilities.is_empty() && end.collateral.is_empty());
        let refund = cash(&e, &a) - before;
        let paid = working - refund;
        assert_eq!(d.balance(&a.pool) - pool_cash, paid);
        let sold = s.balance(&a.stage) - held;
        assert!(sold > 0 && sold <= LOT);
        let received = a.budget * sold / a.quantity;
        let spent = store.get::<_, i128>(&3u32).unwrap_or(0);
        assert!(received >= paid && spent + received <= a.budget);
        token::Client::new(&e, &a.stock).transfer(&a.stage, &a.people.maker, &sold);
        token::Client::new(&e, &a.usd).transfer(&a.stage, &liquidator, &(received + refund));
        assert_eq!(s.balance(&a.people.maker) - maker_stock, sold);
        assert_eq!(d.balance(&liquidator) - starting, working + received - paid);
        let remaining = cash(&e, &a);
        assert_eq!(before - remaining, received);
        store.set(&3u32, &(spent + received));
        store.set(&(k + 2), &true);
        let st = c.get_positions(&user);
        assert!(st.liabilities.is_empty());
        let backstop = c.get_positions(&a.backstop).liabilities.get(1).unwrap_or(0);
        let rate = c.get_reserve(&a.usd).data.d_rate;
        Fill {
            user,
            pool: a.pool,
            liquidator,
            cash: paid,
            received,
            sold,
            returned: st.collateral.get(0).unwrap_or(0),
            reserved: a.budget - spent - received,
            moved: backstop - prior,
            backstop: debt(backstop, rate),
            rate,
            remaining,
        }
    }
    /// Expiry, expired, outstanding slots, escrow balance and certificate present.
    pub fn audit(e: Env) -> (u32, bool, u32, i128, bool) {
        let a = get(&e);
        (
            a.expires,
            e.ledger().sequence() >= a.expires,
            open(&e),
            cash(&e, &a),
            e.storage().instance().has(&2u32),
        )
    }
    pub fn release(e: Env) -> i128 {
        let a = get(&e);
        a.people.maker.require_auth();
        let store = e.storage().instance();
        assert!(
            a.budget > 0
                && !store.has(&4u32)
                && (e.ledger().sequence() >= a.expires || (store.has(&12u32) && store.has(&22u32)))
        );
        // Expiry alone can never unlock a live borrower's backing.
        assert_eq!(open(&e), 0);
        let refund = a.budget - store.get::<_, i128>(&3u32).unwrap_or(0);
        if refund > 0 {
            token::Client::new(&e, &a.usd).transfer(&a.stage, &a.people.maker, &refund);
        }
        store.set(&4u32, &true);
        refund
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

#[cfg(feature = "ticket")]
include!("ticket.rs");
