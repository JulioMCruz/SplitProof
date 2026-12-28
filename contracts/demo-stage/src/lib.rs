//! Sets up the demo. For each visitor it deploys a test stock, a test dollar, a price feed, a
//! SplitProof oracle and two real Blend v2 pools with the same settings and the same loan. The only
//! difference between the pools is the oracle address they were given.
//!
//! The visitor is the lender. The stage itself is the borrower, so that a refused attempt is always
//! refused by the pool and never by a missing signature.
//!
//! Everything here is a stage prop except the oracle and the pools. For the demo only.
#![no_std]

mod parts;

use parts::{
    blend, Action, ActionKind, Asset, Expected, FeedClient, OracleClient, PriceData, Rules,
    TokenClient,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, vec,
    xdr::ScErrorType,
    xdr::ToXdr,
    Address, Bytes, BytesN, ContractExecutable, Env, Error, IntoVal, InvokeError, String, Symbol,
    Val, Vec,
};

/// One unit of the test stock or the test dollar.
pub const UNIT: i128 = 10_000_000;
/// The stock starts at $400 a share.
pub const SHARE_PRICE: i128 = 400 * UNIT;
/// The borrower puts up 10 tokens in each pool and takes $2,000 against them.
pub const COLLATERAL: i128 = 10 * UNIT;
pub const LOAN: i128 = 2_000 * UNIT;
/// What the visitor lends to each pool.
pub const LIQUIDITY: i128 = 50_000 * UNIT;
/// What the borrower tries to take out after a reverse split.
pub const GRAB: i128 = 20_000 * UNIT;
/// Dollars the visitor keeps, enough to bid in a liquidation.
pub const SPARE: i128 = 5_000 * UNIT;

const DAY: u64 = 86_400;
const TTL: u32 = 30 * 17_280;

const SUPPLY: u32 = 0;
const SUPPLY_COLLATERAL: u32 = 2;
const BORROW: u32 = 4;
const USER_LIQUIDATION: u32 = 0;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum StageError {
    NotBuilt = 2,
    /// The announced action has not taken effect yet.
    TooEarly = 3,
}

/// The contracts the stage deploys copies of.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parts {
    pub token: BytesN<32>,
    pub feed: BytesN<32>,
    pub oracle: BytesN<32>,
    pub pool: BytesN<32>,
    pub backstop: Address,
}

/// One visitor's own set of contracts.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Scene {
    pub stock: Address,
    pub usd: Address,
    pub feed: Address,
    pub oracle: Address,
    /// Blend pool that reads the stock feed directly.
    pub plain: Address,
    /// Blend pool that reads SplitProof.
    pub guarded: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Loan {
    /// The price of one token this pool works with. Zero means the pool is stopped.
    pub price: i128,
    pub collateral: i128,
    pub debt: i128,
    pub in_liquidation: bool,
}

/// Everything the demo page shows, read at the same instant.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct View {
    pub now: u64,
    pub scene: Scene,
    pub shares_per_token: i128,
    pub share_price: i128,
    /// The announced split: `num` shares for every `den`. Zeros before the announcement.
    pub num: u32,
    pub den: u32,
    pub effective_at: u64,
    pub oracle_status: u32,
    pub plain: Loan,
    pub guarded: Loan,
    /// Dollars the borrower has taken out of both pools.
    pub cash: i128,
}

/// What each pool answered: `WENT_THROUGH`, `NO_PRICE`, `OTHER` or Blend's own error code.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Outcome {
    pub plain: u32,
    pub guarded: u32,
}

pub const WENT_THROUGH: u32 = 0;
/// The pool stopped, and its oracle has no price for the stock.
pub const NO_PRICE: u32 = 1;
/// The pool stopped for a reason it did not name.
pub const OTHER: u32 = 2;

#[contracttype]
#[derive(Clone)]
enum Key {
    Parts,
    Scene(Address),
    /// How many times this visitor has opened the demo.
    Runs(Address),
}

#[contractevent(topics = ["struck"])]
pub struct Struck {
    #[topic]
    pub visitor: Address,
    pub plain: u32,
    pub guarded: u32,
}

#[contract]
pub struct DemoStage;

#[contractimpl]
impl DemoStage {
    pub fn __constructor(e: Env, parts: Parts) {
        e.storage().instance().set(&Key::Parts, &parts);
    }

    /// Deploy the visitor's stock, dollar, feed, oracle and two pools, fund the pools and
    /// open the same loan in both: 10 tokens in, $2,000 out. Opening again starts over with new
    /// contracts, so one wallet can play every story.
    pub fn open(e: Env, visitor: Address) -> Scene {
        visitor.require_auth();
        let store = e.storage().persistent();
        let runs = Key::Runs(visitor.clone());
        let run = store.get(&runs).unwrap_or(0u32) + 1;
        store.set(&runs, &run);
        store.extend_ttl(&runs, TTL, TTL);
        let parts: Parts = e.storage().instance().get(&Key::Parts).unwrap();
        let me = e.current_contract_address();
        let text = |s: &str| String::from_str(&e, s);
        let deploy = |label: u8| {
            let mut seed: Bytes = visitor.clone().to_xdr(&e);
            seed.extend_from_array(&run.to_be_bytes());
            seed.push_back(label);
            e.deployer().with_current_contract(e.crypto().sha256(&seed))
        };

        let stock = deploy(0).deploy_contract(
            wasm(&parts.token),
            (&me, text("Acme Share (test)"), text("ACMEx"), 0u64),
        );
        let usd = deploy(1).deploy_contract(
            wasm(&parts.token),
            (&me, text("Test Dollar"), text("tUSD"), 0u64),
        );
        let feed = deploy(2).deploy_contract(wasm(&parts.feed), (&me,));
        let oracle = deploy(3).deploy_contract(wasm(&parts.oracle), (&me, &feed));

        let prices = FeedClient::new(&e, &feed);
        quote(&e, &prices, &stock, &usd, SHARE_PRICE);
        OracleClient::new(&e, &oracle).list(
            &stock,
            &ticker(&e),
            &Rules {
                close_before: 10,
                max_move_bps: 2_000,
                max_price_age: DAY,
                max_mark_age: DAY,
            },
            &Expected {
                multiplier: 10i128.pow(18),
                price: SHARE_PRICE,
            },
        );

        let pool = |label: u8, name: &str, oracle: &Address| {
            let deployer = deploy(label);
            let address = deployer.deployed_address();
            let args = (
                &me,
                text(name),
                oracle,
                1_000_000u32,
                4u32,
                0i128,
                &parts.backstop,
                &parts.backstop,
            );
            // Blend asks a pool's admin to sign its creation, and here the admin is this contract.
            sign(&e, &address, "__constructor", args.clone().into_val(&e));
            deployer.deploy_contract(wasm(&parts.pool), args);
            let client = blend::Client::new(&e, &address);
            // The stock counts as collateral at 70% of its value. Dollars can be borrowed.
            for (index, asset, c_factor, l_factor) in
                [(0, &stock, 7_000_000, 0), (1, &usd, 0, 9_500_000)]
            {
                client.queue_set_reserve(asset, &reserve(index, c_factor, l_factor));
                client.set_reserve(asset);
            }
            client.set_status(&0);
            address
        };
        let scene = Scene {
            plain: pool(4, "Plain", &feed),
            guarded: pool(5, "Guarded", &oracle),
            stock,
            usd,
            feed,
            oracle,
        };
        let key = Key::Scene(visitor.clone());
        store.set(&key, &scene);
        store.extend_ttl(&key, TTL, TTL);
        e.storage().instance().extend_ttl(TTL, TTL);
        lend(&e, &visitor, &scene);
        scene
    }

    /// The issuer announces a split that takes effect `seconds` from now, and the oracle records the
    /// price of a share while it still describes the old share count.
    pub fn announce(e: Env, visitor: Address, num: u32, den: u32, seconds: u64) -> Action {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let at = e.ledger().timestamp() + seconds;
        let action =
            TokenClient::new(&e, &scene.stock).announce(&ActionKind::Split, &num, &den, &at);
        OracleClient::new(&e, &scene.oracle).mark(&scene.stock);
        action
    }

    /// The market opens after the split: the feed publishes the new price of one share.
    pub fn publish(e: Env, visitor: Address) -> i128 {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let action = in_effect(&e, &scene);
        let price = SHARE_PRICE * action.den as i128 / action.num as i128;
        let feed = FeedClient::new(&e, &scene.feed);
        quote(&e, &feed, &scene.stock, &scene.usd, price);
        price
    }

    /// Go after both pools in the same transaction. After a split, try to liquidate two healthy
    /// loans. After a reverse split, try to borrow $20,000 more against the same $4,000.
    pub fn strike(e: Env, visitor: Address) -> Outcome {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let action = in_effect(&e, &scene);
        if action.num < action.den {
            return ask(&e, visitor, &scene, GRAB);
        }
        let me = e.current_contract_address();
        let (bid, lot) = (vec![&e, scene.usd.clone()], vec![&e, scene.stock.clone()]);
        both(&e, visitor, &scene, |pool, price| {
            let result = pool.try_new_auction(&USER_LIQUIDATION, &me, &bid, &lot, &100);
            answer(result, price)
        })
    }

    /// An ordinary request: `amount` dollars more from each pool, against the same stock.
    pub fn borrow(e: Env, visitor: Address, amount: i128) -> Outcome {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        ask(&e, visitor, &scene, amount)
    }

    pub fn scene(e: Env, visitor: Address) -> Option<Scene> {
        e.storage().persistent().get(&Key::Scene(visitor))
    }

    pub fn look(e: Env, visitor: Address) -> View {
        let scene = load(&e, &visitor);
        let stock = TokenClient::new(&e, &scene.stock);
        let oracle = OracleClient::new(&e, &scene.oracle);
        let feed = FeedClient::new(&e, &scene.feed);
        let asset = Asset::Stellar(scene.stock.clone());
        let action = stock.next_action().or(stock.last_action());
        View {
            now: e.ledger().timestamp(),
            shares_per_token: stock.multiplier(),
            share_price: amount(feed.lastprice(&ticker(&e))),
            num: action.as_ref().map_or(0, |a| a.num),
            den: action.as_ref().map_or(0, |a| a.den),
            effective_at: action.map_or(0, |a| a.effective_at),
            oracle_status: oracle.status(&scene.stock),
            plain: loan(&e, &scene.plain, &scene, feed.lastprice(&asset)),
            guarded: loan(&e, &scene.guarded, &scene, oracle.lastprice(&asset)),
            cash: TokenClient::new(&e, &scene.usd).balance(&e.current_contract_address()),
            scene,
        }
    }
}

/// Try the same thing in both pools. One that refuses does not stop the other.
fn both(
    e: &Env,
    visitor: Address,
    scene: &Scene,
    attempt: impl Fn(&blend::Client, Option<PriceData>) -> u32,
) -> Outcome {
    let asset = Asset::Stellar(scene.stock.clone());
    let plain_price = FeedClient::new(e, &scene.feed).lastprice(&asset);
    let guarded_price = OracleClient::new(e, &scene.oracle).lastprice(&asset);
    let outcome = Outcome {
        plain: attempt(&blend::Client::new(e, &scene.plain), plain_price),
        guarded: attempt(&blend::Client::new(e, &scene.guarded), guarded_price),
    };
    Struck {
        visitor,
        plain: outcome.plain,
        guarded: outcome.guarded,
    }
    .publish(e);
    outcome
}

fn ask(e: &Env, visitor: Address, scene: &Scene, amount: i128) -> Outcome {
    let me = e.current_contract_address();
    let more = request(e, BORROW, &scene.usd, amount);
    both(e, visitor, scene, |pool, price| {
        answer(pool.try_submit(&me, &me, &me, &more), price)
    })
}

fn amount(price: Option<PriceData>) -> i128 {
    price.map_or(0, |p| p.price)
}

/// The visitor funds both pools, and the stage borrows from them.
fn lend(e: &Env, visitor: &Address, scene: &Scene) {
    let me = e.current_contract_address();
    TokenClient::new(e, &scene.usd).mint(visitor, &(2 * LIQUIDITY + SPARE));
    TokenClient::new(e, &scene.stock).mint(&me, &(2 * COLLATERAL));
    for pool in [&scene.plain, &scene.guarded] {
        let client = blend::Client::new(e, pool);
        let supply = request(e, SUPPLY, &scene.usd, LIQUIDITY);
        client.submit(visitor, visitor, visitor, &supply);

        let deposit = (&me, pool, COLLATERAL).into_val(e);
        sign(e, &scene.stock, "transfer", deposit);
        let mut borrow = request(e, SUPPLY_COLLATERAL, &scene.stock, COLLATERAL);
        borrow.append(&request(e, BORROW, &scene.usd, LOAN));
        client.submit(&me, &me, &me, &borrow);
    }
}

/// Let the next call this contract makes use its signature for `contract.function(args)`.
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

fn load(e: &Env, visitor: &Address) -> Scene {
    let key = Key::Scene(visitor.clone());
    let Some(scene) = e.storage().persistent().get(&key) else {
        panic_with_error!(e, StageError::NotBuilt);
    };
    scene
}

fn in_effect(e: &Env, scene: &Scene) -> Action {
    let Some(action) = TokenClient::new(e, &scene.stock).last_action() else {
        panic_with_error!(e, StageError::TooEarly);
    };
    action
}

fn ticker(e: &Env) -> Asset {
    Asset::Other(Symbol::new(e, "ACME"))
}

/// The feed quotes one share. It answers for the ticker and for the token's address, which is how a
/// pool is wired up when nobody thinks about splits.
fn quote(e: &Env, feed: &FeedClient, stock: &Address, usd: &Address, share_price: i128) {
    feed.set_price(&ticker(e), &share_price);
    feed.set_price(&Asset::Stellar(stock.clone()), &share_price);
    feed.set_price(&Asset::Stellar(usd.clone()), &UNIT);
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

fn answer<T, E>(
    result: Result<Result<T, E>, Result<Error, InvokeError>>,
    price: Option<PriceData>,
) -> u32 {
    match result {
        Ok(_) => WENT_THROUGH,
        Err(Ok(error)) if error.is_type(ScErrorType::Contract) => error.get_code(),
        Err(_) if price.is_none() => NO_PRICE,
        Err(_) => OTHER,
    }
}

fn loan(e: &Env, pool: &Address, scene: &Scene, price: Option<PriceData>) -> Loan {
    let client = blend::Client::new(e, pool);
    let me = e.current_contract_address();
    let positions = client.get_positions(&me);
    let debt_shares = positions.liabilities.get(1).unwrap_or(0);
    let rate = client.get_reserve(&scene.usd).data.d_rate;
    Loan {
        price: amount(price),
        collateral: positions.collateral.get(0).unwrap_or(0),
        debt: debt_shares * rate / 1_000_000_000_000,
        in_liquidation: client.try_get_auction(&USER_LIQUIDATION, &me).is_ok(),
    }
}
