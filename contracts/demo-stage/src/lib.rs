//! Sets up the demo. For each visitor it deploys a test dollar, a price feed, a share registry, two
//! oracles and two real Blend v2.1 pools with the same settings and the same loan. The only difference
//! between the pools is the oracle address they were given.
//!
//! The careful pool multiplies the latest share price by the latest share count. The other one reads
//! SplitProof, which uses the same two numbers. In the crash there is no split, and the careful pool
//! also has a price guard: it stops when the value jumps more than 20%. The test stocks are classic
//! Stellar assets, so they cannot tell their own share count, like the stock tokens on Stellar today.
//!
//! The visitor is the lender. The stage itself is the borrower, so that a refused attempt is always
//! refused by the pool and never by a missing signature.
//!
//! Everything here is a stage prop except the oracle, the registry and the pools. For the demo only.
#![no_std]

mod parts;

use parts::{
    blend, Asset, Count, DollarClient, Expected, FeedClient, OracleClient, PriceData,
    RegistryClient, Report, Rules, Source,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::StellarAssetClient,
    vec,
    xdr::ScErrorType,
    xdr::ToXdr,
    Address, Bytes, BytesN, ContractExecutable, Env, Error, IntoVal, InvokeError, String, Symbol,
    Val, Vec,
};

/// One unit of the test stock or the test dollar.
pub const UNIT: i128 = 10_000_000;
/// What a SanDisk share cost when the market closed on November 19, 2026, and when it opened on the
/// 20th. In between, every share became eight.
pub const SHARE_BEFORE: i128 = 75_516 * UNIT / 100;
pub const SHARE_AFTER: i128 = 8_991 * UNIT / 100;
pub const SHARES_AFTER: i128 = 8;
/// What an IBM share cost when the market closed on July 13, 2026, when it opened the next day, and
/// when it closed on July 22. It never split.
pub const CRASH_BEFORE: i128 = 29_023 * UNIT / 100;
pub const CRASH_OPEN: i128 = 22_637 * UNIT / 100;
pub const CRASH_LOW: i128 = 20_577 * UNIT / 100;
/// The jump at which a price guard stops, in basis points.
pub const GUARD_LIMIT: u32 = 2_000;
/// The borrower puts up 10 tokens in each pool and takes $4,000 against SanDisk, or $1,900 against
/// IBM.
pub const COLLATERAL: i128 = 10 * UNIT;
pub const LOAN: i128 = 4_000 * UNIT;
pub const CRASH_LOAN: i128 = 1_900 * UNIT;
/// What the visitor lends to each pool.
pub const LIQUIDITY: i128 = 50_000 * UNIT;
/// What the borrower tries to take out when its stock looks eight times more valuable.
pub const GRAB: i128 = 20_000 * UNIT;
/// Dollars the visitor keeps, enough to bid in a liquidation.
pub const SPARE: i128 = 5_000 * UNIT;

/// One share per token, with 18 decimals.
const ONE: i128 = 1_000_000_000_000_000_000;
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
    /// The steps go in order.
    WrongStep = 3,
}

/// A split changes two numbers. Which one changes first? Or is there no split at all?
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Story {
    /// The market trades the new shares before the token takes the split in.
    PriceFirst = 0,
    /// The token takes the split in, and the feed repeats the old price.
    CountFirst = 1,
    /// The stock really falls, and one of the pools has a price guard.
    Crash = 2,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Step {
    Opened = 0,
    Announced = 1,
    OneChanged = 2,
    BothChanged = 3,
}

/// The contracts the stage deploys copies of, and two it shares between visitors.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parts {
    pub dollar: BytesN<32>,
    pub feed: BytesN<32>,
    pub registry: BytesN<32>,
    pub oracle: BytesN<32>,
    pub multiply: BytesN<32>,
    pub pool: BytesN<32>,
    pub backstop: Address,
    /// Classic Stellar assets. The stage is their administrator, so it can hand out test stock.
    pub sndk: Address,
    pub ibm: Address,
}

/// One visitor's own set of contracts.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Scene {
    pub story: Story,
    pub step: Step,
    pub stock: Address,
    pub usd: Address,
    pub feed: Address,
    pub registry: Address,
    /// SplitProof.
    pub oracle: Address,
    /// Blend pool that multiplies the latest price by the latest share count. In the crash, with a
    /// price guard.
    pub careful: Address,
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
    pub oracle_status: u32,
    pub careful: Loan,
    pub guarded: Loan,
}

/// What each pool answered: `WENT_THROUGH`, `NO_PRICE`, `OTHER` or Blend's own error code.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Outcome {
    pub careful: u32,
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
    pub careful: u32,
    pub guarded: u32,
}

#[contract]
pub struct DemoStage;

#[contractimpl]
impl DemoStage {
    pub fn __constructor(e: Env, parts: Parts) {
        e.storage().instance().set(&Key::Parts, &parts);
    }

    /// Deploy the visitor's dollar, feed, registry, oracles and pools, fund the pools and open the
    /// same loan in both. Opening again starts over with new contracts, so one wallet can play every
    /// story.
    pub fn open(e: Env, visitor: Address, story: Story) -> Scene {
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

        let (stock, price, limit) = match story {
            Story::Crash => (parts.ibm, CRASH_BEFORE, GUARD_LIMIT),
            _ => (parts.sndk, SHARE_BEFORE, 0),
        };
        let usd = deploy(0).deploy_contract(
            wasm(&parts.dollar),
            (&me, text("Test Dollar"), text("tUSD"), 0u64),
        );
        let feed = deploy(1).deploy_contract(wasm(&parts.feed), (&me,));
        let registry =
            deploy(2).deploy_contract(wasm(&parts.registry), (vec![&e, me.clone()], 1u32));
        let oracle = deploy(3).deploy_contract(wasm(&parts.oracle), (&me, &feed));
        let share = ticker(&e, story);
        let multiply = deploy(4).deploy_contract(
            wasm(&parts.multiply),
            (&feed, &registry, &stock, &share, limit),
        );

        quote(&e, &feed, &usd, &share, price);
        report(&e, &registry, &stock, (ONE, 0));
        OracleClient::new(&e, &oracle).list(
            &stock,
            &share,
            &Source::Registry(registry.clone()),
            &Rules {
                close_before: 15 * 60,
                max_move_bps: 2_000,
                max_price_age: DAY,
                max_mark_age: DAY,
                #[cfg(feature = "missing-demo")]
                max_count_age: 60,
                #[cfg(not(feature = "missing-demo"))]
                max_count_age: DAY,
                watch_for: DAY,
            },
            &Expected {
                multiplier: ONE,
                price,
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
            story,
            step: Step::Opened,
            careful: pool(5, "Careful", &multiply),
            guarded: pool(6, "Guarded", &oracle),
            stock,
            usd,
            feed,
            registry,
            oracle,
        };
        save(&e, &visitor, &scene);
        e.storage().instance().extend_ttl(TTL, TTL);
        lend(&e, &visitor, &scene);
        scene
    }

    /// The split is announced half a day ahead, as it really was, and SplitProof records the price of a share while it
    /// still describes the old share count.
    pub fn announce(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::Announced);
        let later = e.ledger().timestamp() + DAY / 2;
        report(
            &e,
            &scene.registry,
            &scene.stock,
            (SHARES_AFTER * ONE, later),
        );
        OracleClient::new(&e, &scene.oracle).mark(&scene.stock);
    }

    /// One of the two numbers changes, and the other one does not yet. Or the stock crashes.
    pub fn change_one(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::OneChanged);
        let price = match scene.story {
            Story::PriceFirst => SHARE_AFTER,
            Story::CountFirst => {
                split_now(&e, &scene);
                SHARE_BEFORE
            }
            Story::Crash => CRASH_OPEN,
        };
        scene.quote(&e, price);
    }

    /// The other one follows. The feed publishes the price of a new share either way. A stock that
    /// crashed keeps falling.
    pub fn change_other(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::BothChanged);
        if scene.story == Story::PriceFirst {
            split_now(&e, &scene);
        }
        let crashed = scene.story == Story::Crash;
        scene.quote(&e, if crashed { CRASH_LOW } else { SHARE_AFTER });
    }

    /// Go after both pools in the same transaction. When the share count changed first, try to borrow
    /// $20,000 more against the same stock. Otherwise try to liquidate both loans: healthy ones in a
    /// split, and ones that need it in a crash.
    pub fn strike(e: Env, visitor: Address) -> Outcome {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        if scene.story == Story::CountFirst {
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
        View {
            now: e.ledger().timestamp(),
            shares_per_token: RegistryClient::new(&e, &scene.registry)
                .share_info_of(&scene.stock)
                .multiplier,
            share_price: amount(
                FeedClient::new(&e, &scene.feed).lastprice(&ticker(&e, scene.story)),
            ),
            oracle_status: OracleClient::new(&e, &scene.oracle).status(&scene.stock),
            careful: loan(&e, &scene.careful, &scene),
            guarded: loan(&e, &scene.guarded, &scene),
            scene,
        }
    }
}

// Only built for the isolated late-report replay. The fixture source changes
// independently of the registry. A fresh scene gets a fresh registry address.
#[cfg(feature = "late-demo")]
#[contractimpl]
impl DemoStage {
    pub fn late_price(e: Env, visitor: Address) -> View {
        visitor.require_auth();
        let mut scene = load(&e, &visitor);
        if scene.story != Story::PriceFirst || scene.step != Step::Opened {
            panic_with_error!(&e, StageError::WrongStep);
        }
        scene.step = Step::OneChanged;
        save(&e, &visitor, &scene);
        scene.quote(&e, SHARE_AFTER);
        e.storage()
            .temporary()
            .set(&scene.registry, &e.ledger().timestamp());
        Self::look(e, visitor)
    }

    pub fn late_watch(e: Env, visitor: Address) -> (i128, u64, i128, u64) {
        let scene = load(&e, &visitor);
        let at: u64 = e.storage().temporary().get(&scene.registry).unwrap_or(0);
        let count = RegistryClient::new(&e, &scene.registry).share_info_of(&scene.stock);
        (
            if at == 0 { ONE } else { SHARES_AFTER * ONE },
            at,
            count.multiplier,
            e.ledger().timestamp(),
        )
    }

    pub fn late_report(e: Env, visitor: Address) -> View {
        let scene = enter(&e, &visitor, Step::BothChanged);
        let at: u64 = e.storage().temporary().get(&scene.registry).unwrap();
        if e.ledger().timestamp() <= at {
            panic_with_error!(&e, StageError::WrongStep);
        }
        report(&e, &scene.registry, &scene.stock, (SHARES_AFTER * ONE, at));
        Self::look(e, visitor)
    }

    pub fn late_review(e: Env, visitor: Address) -> View {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        if scene.step != Step::BothChanged || !e.storage().temporary().has(&scene.registry) {
            panic_with_error!(&e, StageError::WrongStep);
        }
        OracleClient::new(&e, &scene.oracle).list(
            &scene.stock,
            &ticker(&e, scene.story),
            &Source::Registry(scene.registry.clone()),
            &Rules {
                close_before: 15 * 60,
                max_move_bps: 2_000,
                max_price_age: DAY,
                max_mark_age: DAY,
                max_count_age: DAY,
                watch_for: DAY,
            },
            &Expected {
                multiplier: SHARES_AFTER * ONE,
                price: SHARES_AFTER * SHARE_AFTER,
            },
        );
        Self::look(e, visitor)
    }
}

// Isolated reverse-split fixture. Only the share quote changes. There is
// deliberately no registry update, mark or intervention by a watcher.
#[cfg(feature = "missing-demo")]
#[contractimpl]
impl DemoStage {
    /// Accelerated test only. The count stays valid for 60s, the next report is due at +30s.
    pub fn arm_schedule(e: Env, visitor: Address) -> u64 {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let checked = RegistryClient::new(&e, &scene.registry)
            .share_info_of(&scene.stock)
            .checked_at;
        OracleClient::new(&e, &scene.oracle).set_schedule(
            &scene.stock,
            &Some(parts::Schedule {
                period: 30,
                offset: checked % 30,
                grace: 5,
            }),
        );
        checked + 35
    }

    pub fn reverse_price(e: Env, visitor: Address) -> (i128, View) {
        visitor.require_auth();
        let mut scene = load(&e, &visitor);
        if scene.story != Story::PriceFirst || scene.step != Step::Opened {
            panic_with_error!(&e, StageError::WrongStep);
        }
        scene.step = Step::OneChanged;
        save(&e, &visitor, &scene);
        scene.quote(&e, SHARE_BEFORE * 8);
        (ONE / 8, Self::look(e, visitor))
    }

    pub fn count_age(e: Env, visitor: Address) -> (u64, View) {
        let scene = load(&e, &visitor);
        let count = RegistryClient::new(&e, &scene.registry).share_info_of(&scene.stock);
        (count.checked_at, Self::look(e, visitor))
    }

    pub fn pay_back(e: Env, visitor: Address) -> View {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let me = e.current_contract_address();
        const REPAY: u32 = 5;
        let amount = 100 * UNIT;
        let payment = request(&e, REPAY, &scene.usd, amount);
        sign(
            &e,
            &scene.usd,
            "transfer",
            (&me, &scene.guarded, amount).into_val(&e),
        );
        blend::Client::new(&e, &scene.guarded).submit(&me, &me, &me, &payment);
        Self::look(e, visitor)
    }
}

/// Try the same thing in both pools. One that refuses does not stop the other.
fn both(
    e: &Env,
    visitor: Address,
    scene: &Scene,
    attempt: impl Fn(&blend::Client, Option<PriceData>) -> u32,
) -> Outcome {
    let attempt = |pool| {
        let pool = blend::Client::new(e, pool);
        let price = price_in(e, &pool, scene);
        attempt(&pool, price)
    };
    let outcome = Outcome {
        careful: attempt(&scene.careful),
        guarded: attempt(&scene.guarded),
    };
    Struck {
        visitor,
        careful: outcome.careful,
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

/// The price of one token, asked the way the pool asks for it.
fn price_in(e: &Env, pool: &blend::Client, scene: &Scene) -> Option<PriceData> {
    let oracle = pool.get_config().oracle;
    OracleClient::new(e, &oracle).lastprice(&Asset::Stellar(scene.stock.clone()))
}

fn amount(price: Option<PriceData>) -> i128 {
    price.map_or(0, |p| p.price)
}

/// The visitor funds both pools, and the stage borrows from them.
fn lend(e: &Env, visitor: &Address, scene: &Scene) {
    let me = e.current_contract_address();
    let crash = scene.story == Story::Crash;
    let loan = if crash { CRASH_LOAN } else { LOAN };
    DollarClient::new(e, &scene.usd).mint(visitor, &(2 * LIQUIDITY + SPARE));
    StellarAssetClient::new(e, &scene.stock).mint(&me, &(2 * COLLATERAL));
    for pool in [&scene.careful, &scene.guarded] {
        let client = blend::Client::new(e, pool);
        let supply = request(e, SUPPLY, &scene.usd, LIQUIDITY);
        client.submit(visitor, visitor, visitor, &supply);

        let deposit = (&me, pool, COLLATERAL).into_val(e);
        sign(e, &scene.stock, "transfer", deposit);
        let mut borrow = request(e, SUPPLY_COLLATERAL, &scene.stock, COLLATERAL);
        borrow.append(&request(e, BORROW, &scene.usd, loan));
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

fn save(e: &Env, visitor: &Address, scene: &Scene) {
    let key = Key::Scene(visitor.clone());
    let store = e.storage().persistent();
    store.set(&key, scene);
    store.extend_ttl(&key, TTL, TTL);
}

/// Move the visitor to a step, from the one before it. Nobody announces a crash.
fn enter(e: &Env, visitor: &Address, to: Step) -> Scene {
    visitor.require_auth();
    let mut scene = load(e, visitor);
    let next = match (scene.step, scene.story) {
        (Step::Opened, Story::Crash) => Some(Step::OneChanged),
        (Step::Opened, _) => Some(Step::Announced),
        (Step::Announced, _) => Some(Step::OneChanged),
        (Step::OneChanged, _) => Some(Step::BothChanged),
        (Step::BothChanged, _) => None,
    };
    if next != Some(to) {
        panic_with_error!(e, StageError::WrongStep);
    }
    scene.step = to;
    save(e, visitor, &scene);
    scene
}

fn ticker(e: &Env, story: Story) -> Asset {
    let crash = story == Story::Crash;
    Asset::Other(Symbol::new(e, if crash { "IBM" } else { "SNDK" }))
}

/// The feed quotes one share, and repeats that a dollar is a dollar.
fn quote(e: &Env, feed: &Address, usd: &Address, share: &Asset, price: i128) {
    let feed = FeedClient::new(e, feed);
    feed.set_price(share, &price);
    feed.set_price(&Asset::Stellar(usd.clone()), &UNIT);
}

impl Scene {
    fn quote(&self, e: &Env, price: i128) {
        quote(e, &self.feed, &self.usd, &ticker(e, self.story), price);
    }
}

/// Tell the registry how many shares a token stands for from a given moment on.
fn report(e: &Env, registry: &Address, stock: &Address, (after, effective_at): (i128, u64)) {
    let count = Count {
        before: ONE,
        after,
        effective_at,
        origin: String::from_str(e, "demo"),
    };
    let reports = vec![
        e,
        Report {
            token: stock.clone(),
            count,
        },
    ];
    RegistryClient::new(e, registry).report(&e.current_contract_address(), &reports);
}

/// The demo does not make anybody wait half a day: the date is moved up.
fn split_now(e: &Env, scene: &Scene) {
    let now = e.ledger().timestamp();
    report(e, &scene.registry, &scene.stock, (SHARES_AFTER * ONE, now));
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

fn loan(e: &Env, pool: &Address, scene: &Scene) -> Loan {
    let client = blend::Client::new(e, pool);
    let me = e.current_contract_address();
    let positions = client.get_positions(&me);
    let debt_shares = positions.liabilities.get(1).unwrap_or(0);
    let rate = client.get_reserve(&scene.usd).data.d_rate;
    Loan {
        price: amount(price_in(e, &client, scene)),
        collateral: positions.collateral.get(0).unwrap_or(0),
        debt: debt_shares * rate / 1_000_000_000_000,
        in_liquidation: client.try_get_auction(&USER_LIQUIDATION, &me).is_ok(),
    }
}
