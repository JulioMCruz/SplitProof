//! Disposable Stellar testnet fixture. No issuer keys, wallets or real QQQ are used.
//! A fixed borrower lets the same request reach Blend on both sides of expiry.
#![no_std]
mod parts;
use parts::{
    blend, Asset, Count, DollarClient, Expected, FeedClient, OracleClient, RegistryClient, Report,
    Rules, Source,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, contracttype,
    token::StellarAssetClient,
    vec, Address, BytesN, ContractExecutable, Env, IntoVal, String, Symbol, Val, Vec,
};

const UNIT: i128 = 10_000_000;
const ONE: i128 = 1_000_000_000_000_000_000;
const COLLATERAL: i128 = 3_611_451_056;
const DEBT: i128 = 1_309_241_800_000;
const LIQUIDITY: i128 = 400_000 * UNIT;
const INCREASE: i128 = 35_000 * UNIT;

#[contracttype]
#[derive(Clone)]
pub struct Parts {
    pub owner: Address,
    pub stock: Address,
    pub backstop: Address,
    pub feed: BytesN<32>,
    pub router: BytesN<32>,
    pub pool: BytesN<32>,
    pub oracle: BytesN<32>,
    pub dollar: BytesN<32>,
    pub registry: BytesN<32>,
    pub signed: Address,
    pub source: Address,
    pub reference: Address,
}
#[contracttype]
#[derive(Clone)]
pub struct Route {
    pub asset: Asset,
    pub feed: Address,
    pub name: Asset,
}
#[contracttype]
#[derive(Clone)]
pub struct Scene {
    pub pool: Address,
    pub oracle: Address,
    pub stock: Address,
    pub usd: Address,
    pub router: Address,
    pub registry: Address,
    pub multiplier: i128,
    pub checked_at: u64,
}
#[contracttype]
#[derive(Clone)]
pub struct Receipt {
    pub now: u64,
    pub posted: u64,
    pub per_share: i128,
    pub per_token: i128,
    pub status: u32,
    pub accepted: bool,
    pub amount: i128,
    pub action: u32,
    pub debt: i128,
    pub debt_shares: i128,
    pub balance: i128,
    pub collateral: i128,
    pub scene: Scene,
}

#[contract]
pub struct QqqStage;
#[contractimpl]
impl QqqStage {
    pub fn __constructor(e: Env, parts: Parts) {
        e.storage().instance().set(&0u32, &parts);
    }

    pub fn open(e: Env, visitor: Address) -> Scene {
        let p = authorize(&e, &visitor);
        assert!(!e.storage().instance().has(&1u32));
        let me = e.current_contract_address();
        let deploy = |i: u8| {
            e.deployer()
                .with_current_contract(BytesN::from_array(&e, &[i; 32]))
        };
        let text = |s: &str| String::from_str(&e, s);
        let stock = p.stock;
        let share = Asset::Other(Symbol::new(&e, "QQQ"));
        let source = RegistryClient::new(&e, &p.source).share_info_of(&p.reference);
        let now = e.ledger().timestamp();
        assert!(
            source.multiplier > 0
                && source.next_action_id == 0
                && source.checked_at <= now
                && now - source.checked_at < 3600
        );
        let usd = deploy(0).deploy_contract(
            wasm(&p.dollar),
            (&me, text("Test Dollar"), text("tUSD"), 0u64),
        );
        let dollar_feed = deploy(1).deploy_contract(wasm(&p.feed), (&me,));
        FeedClient::new(&e, &dollar_feed).set_price(&Asset::Stellar(usd.clone()), &UNIT);
        let route = Route {
            asset: share.clone(),
            name: share.clone(),
            feed: p.signed.clone(),
        };
        let router = deploy(2).deploy_contract(wasm(&p.router), (&dollar_feed, vec![&e, route]));
        let registry = deploy(3).deploy_contract(wasm(&p.registry), (vec![&e, me.clone()], 1u32));
        let count = Count {
            before: source.multiplier,
            after: source.multiplier,
            effective_at: 0,
            origin: text("QQQ testnet mirror"),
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
        assert!(price.timestamp <= now && now - price.timestamp < 300);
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
                multiplier: source.multiplier,
                price: price.price * source.multiplier / ONE,
            },
        );
        let builder = deploy(5);
        let pool = builder.deployed_address();
        let args = (
            &me,
            text("QQQ price expiry"),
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
        for (index, asset, c, l) in [(0, &stock, 7_000_000, 0), (1, &usd, 0, 10_000_000)] {
            client.queue_set_reserve(asset, &reserve(index, c, l));
            client.set_reserve(asset);
        }
        client.set_status(&0);
        DollarClient::new(&e, &usd).mint(&visitor, &LIQUIDITY);
        StellarAssetClient::new(&e, &stock).mint(&me, &COLLATERAL);
        client.submit(
            &visitor,
            &visitor,
            &visitor,
            &request(&e, 0, &usd, LIQUIDITY),
        );
        sign(
            &e,
            &stock,
            "transfer",
            (&me, &pool, COLLATERAL).into_val(&e),
        );
        let mut deposit = request(&e, 2, &stock, COLLATERAL);
        deposit.append(&request(&e, 4, &usd, DEBT));
        client.submit(&me, &me, &me, &deposit);
        let scene = Scene {
            pool,
            oracle,
            stock,
            usd,
            router,
            registry,
            multiplier: source.multiplier,
            checked_at: source.checked_at,
        };
        e.storage().instance().set(&1u32, &scene);
        scene
    }

    pub fn snapshot(e: Env, visitor: Address) -> Receipt {
        authorize(&e, &visitor);
        receipt(&e, 0, 0, true)
    }
    pub fn draw(e: Env, visitor: Address, amount: i128) -> Receipt {
        authorize(&e, &visitor);
        assert!(amount == INCREASE || amount == 50_000 * UNIT);
        let s: Scene = e.storage().instance().get(&1u32).unwrap();
        let me = e.current_contract_address();
        let client = blend::Client::new(&e, &s.pool);
        let accepted = matches!(
            client.try_submit(&me, &me, &me, &request(&e, 4, &s.usd, amount)),
            Ok(Ok(_))
        );
        receipt(&e, 4, amount, accepted)
    }
    pub fn repay(e: Env, visitor: Address, amount: i128) -> Receipt {
        authorize(&e, &visitor);
        assert!(amount == INCREASE || amount == 100 * UNIT);
        let s: Scene = e.storage().instance().get(&1u32).unwrap();
        let me = e.current_contract_address();
        sign(&e, &s.usd, "transfer", (&me, &s.pool, amount).into_val(&e));
        blend::Client::new(&e, &s.pool).submit(&me, &me, &me, &request(&e, 5, &s.usd, amount));
        receipt(&e, 5, amount, true)
    }
}
fn authorize(e: &Env, owner: &Address) -> Parts {
    let p: Parts = e.storage().instance().get(&0u32).unwrap();
    assert_eq!(*owner, p.owner);
    owner.require_auth();
    p
}
fn receipt(e: &Env, action: u32, amount: i128, accepted: bool) -> Receipt {
    let s: Scene = e.storage().instance().get(&1u32).unwrap();
    let client = blend::Client::new(e, &s.pool);
    let me = e.current_contract_address();
    let positions = client.get_positions(&me);
    let debt_shares = positions.liabilities.get(1).unwrap_or(0);
    let rate = client.get_reserve(&s.usd).data.d_rate;
    let source = FeedClient::new(e, &s.router)
        .lastprice(&Asset::Other(Symbol::new(e, "QQQ")))
        .unwrap();
    let oracle = OracleClient::new(e, &client.get_config().oracle);
    let price = oracle.lastprice(&Asset::Stellar(s.stock.clone()));
    Receipt {
        now: e.ledger().timestamp(),
        posted: source.timestamp,
        per_share: source.price,
        per_token: price.map_or(0, |v| v.price),
        status: oracle.status(&s.stock),
        accepted,
        amount,
        action,
        debt: debt_shares * rate / 1_000_000_000_000,
        debt_shares,
        balance: DollarClient::new(e, &s.usd).balance(&me),
        collateral: positions.collateral.get(0).unwrap_or(0),
        scene: s,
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
