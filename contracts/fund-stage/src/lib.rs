//! Sets up the fund's demo, and plays the fund in it.
//!
//! The fund is tFUND, a classic Stellar asset with the same switches as BENJI: its issuer approves
//! every holder and can take shares back. This contract is the only administrator of tFUND, and it
//! only does what its functions say: approve the accounts and contracts of one demo, hand out its
//! shares, and pay its dividend. Nobody has a key that can do more.
//!
//! Each visitor gets a vault, a price feed, a SplitProof and one or two Blend v2.1 pools. The visitor's
//! own accounts put the shares in, borrow Circle's test dollars, pay them back and go home with the
//! shares. They call the vault and the pools directly, not through here.
//!
//! In `Night` two pools take the same shares and give the same loan. One takes them as they are, and
//! the other one takes the vault's token. The other stories have the second pool only.
#![no_std]

mod parts;

use parts::{blend, Asset, Expected, FeedClient, OracleClient, Rules, Source, VaultClient};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::StellarAssetClient,
    vec,
    xdr::{ScErrorType, ToXdr},
    Address, Bytes, BytesN, ContractExecutable, Env, IntoVal, String, Symbol, Val, Vec,
};

/// One share, or one dollar.
pub const UNIT: i128 = 10_000_000;
/// One share per token, with 18 decimals.
const ONE: i128 = 1_000_000_000_000_000_000;

/// What each borrower gets on the quiet night. A share is worth $1.
pub const SHARES: i128 = 1_000_000 * UNIT;
/// What BENJI paid per share on the night of December 27, 2026: 0.011329949%, with 18 decimals.
pub const NIGHT: i128 = 113_299_490_000_000;

/// The day that a dividend left the value of TECHX, December 26, 2025: the value of a share the day
/// before and that day, and what it paid per share four days later.
pub const DAY_SHARES: i128 = 500 * UNIT;
pub const BEFORE: i128 = 2_398 * UNIT / 100;
pub const AFTER: i128 = 2_284 * UNIT / 100;
pub const AMOUNT: i128 = 1_143 * UNIT / 1_000;
/// In the mismatch only a tenth of the shares arrives.
const MISMATCH: i128 = 10;
/// How much of the loan a bidder asks for, in percent. Blend gives no more than what makes the loan
/// healthy again.
const PART: u32 = 60;

const DAY: u64 = 86_400;
const TTL: u32 = 30 * 17_280;
const USER_LIQUIDATION: u32 = 0;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum StageError {
    NotBuilt = 2,
    /// The steps go in order.
    WrongStep = 3,
    /// `Night` has two borrowers, and the other stories have one.
    WrongBorrowers = 4,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Story {
    /// One night of BENJI, with and without the vault.
    Night = 0,
    /// The value falls 4.75% because the fund pays a dividend.
    Dividend = 1,
    /// The value falls as much, and there is no dividend.
    Crash = 2,
    /// A dividend was announced, and what arrives does not explain the fall.
    Mismatch = 3,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Step {
    Opened = 0,
    Approved = 1,
    Announced = 2,
    Fallen = 3,
    Paid = 4,
}

/// The contracts the stage deploys copies of, and three that everybody shares.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parts {
    pub vault: BytesN<32>,
    pub feed: BytesN<32>,
    pub oracle: BytesN<32>,
    pub pool: BytesN<32>,
    pub backstop: Address,
    /// The stand-in fund. The stage is its administrator.
    pub fund: Address,
    /// Circle's test USDC. The stage has no power over it.
    pub usdc: Address,
}

/// One visitor's own set of contracts.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Scene {
    pub story: Story,
    pub step: Step,
    pub fund: Address,
    pub usdc: Address,
    pub feed: Address,
    pub vault: Address,
    /// SplitProof.
    pub oracle: Address,
    /// Blend pool that takes the vault's token and reads SplitProof.
    pub guarded: Address,
    /// Blend pool that takes the fund's shares as they are. Only on the quiet night.
    pub plain: Option<Address>,
}

/// Everything there is to see, read at the same instant.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct View {
    pub now: u64,
    pub scene: Scene,
    /// What SplitProof says a vault token is worth. Zero means it gives no price.
    pub price: i128,
    pub oracle_status: u32,
    pub vault_shares: i128,
    pub vault_tokens: i128,
    /// Shares that the plain pool gave to its backstop.
    pub backstop_shares: i128,
}

pub const WENT_THROUGH: u32 = 0;
/// The pool stopped, and its oracle has no price.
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

/// The fund paid its dividend. Shares that went to the plain pool are now its backstop's.
#[contractevent(topics = ["paid"])]
pub struct Paid {
    #[topic]
    pub visitor: Address,
    pub to_vault: i128,
    pub to_backstop: i128,
}

/// Somebody tried to liquidate the loan: `WENT_THROUGH`, `NO_PRICE`, `OTHER` or Blend's own error.
#[contractevent(topics = ["struck"])]
pub struct Struck {
    #[topic]
    pub visitor: Address,
    pub answer: u32,
}

#[contract]
pub struct FundStage;

#[contractimpl]
impl FundStage {
    pub fn __constructor(e: Env, parts: Parts) {
        e.storage().instance().set(&Key::Parts, &parts);
    }

    /// Deploy the visitor's feed, vault, oracle and pools. Opening again starts over with new ones.
    pub fn open(e: Env, visitor: Address, story: Story) -> Scene {
        visitor.require_auth();
        let store = e.storage().persistent();
        let runs = Key::Runs(visitor.clone());
        let run = store.get(&runs).unwrap_or(0u32) + 1;
        store.set(&runs, &run);
        store.extend_ttl(&runs, TTL, TTL);
        let parts: Parts = e.storage().instance().get(&Key::Parts).unwrap();
        let (fund, usdc) = (parts.fund.clone(), parts.usdc.clone());
        let me = e.current_contract_address();
        let text = |s: &str| String::from_str(&e, s);
        let deploy = |label: u8| {
            let mut seed: Bytes = visitor.clone().to_xdr(&e);
            seed.extend_from_array(&run.to_be_bytes());
            seed.push_back(label);
            e.deployer().with_current_contract(e.crypto().sha256(&seed))
        };

        let feed = deploy(0).deploy_contract(wasm(&parts.feed), (&me,));
        let vault = deploy(1).deploy_contract(
            wasm(&parts.vault),
            (&fund, &me, NIGHT, text("Vault tFUND"), text("vtFUND")),
        );
        let oracle = deploy(2).deploy_contract(wasm(&parts.oracle), (&me, &feed));
        let value = if story == Story::Night { UNIT } else { BEFORE };
        FeedClient::new(&e, &feed).set_price(&Asset::Stellar(usdc.clone()), &UNIT);
        publish(&e, &feed, &fund, value);
        // Nobody can wait for a real day here. A real listing closes some hours before the date.
        let rules = Rules {
            close_before: 0,
            max_move_bps: 200,
            max_price_age: DAY,
            max_mark_age: DAY,
            max_count_age: DAY,
            watch_for: DAY,
        };
        let expected = Expected {
            multiplier: ONE,
            price: value,
        };
        // SplitProof has no price for a vault that the issuer of the fund did not approve.
        StellarAssetClient::new(&e, &fund).set_authorized(&vault, &true);
        OracleClient::new(&e, &oracle).list(&vault, &share(&e), &Source::Vault, &rules, &expected);

        let pool = |label: u8, name: &str, oracle: &Address, collateral: &Address| {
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
            // Blend asks a pool's admin to sign its creation, and here the admin is this contract. It
            // has no function that uses that role again.
            sign(&e, &address, "__constructor", args.clone().into_val(&e));
            deployer.deploy_contract(wasm(&parts.pool), args);
            let client = blend::Client::new(&e, &address);
            // The collateral counts at 90% of its value. Dollars can be borrowed.
            for (index, asset, c_factor, l_factor) in
                [(0, collateral, 9_000_000, 0), (1, &usdc, 0, 9_500_000)]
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
            guarded: pool(3, "With the vault", &oracle, &vault),
            plain: (story == Story::Night).then(|| pool(4, "Blend alone", &feed, &fund)),
            fund,
            usdc,
            feed,
            vault,
            oracle,
        };
        save(&e, &visitor, &scene);
        e.storage().instance().extend_ttl(TTL, TTL);
        scene
    }

    /// The issuer of the fund approves the borrowers and the pool that takes the shares as they are, as
    /// it did with the vault, and hands each borrower the same shares. The borrowers need a trustline.
    pub fn approve(e: Env, visitor: Address, borrowers: Vec<Address>) {
        let scene = enter(&e, &visitor, Step::Approved);
        let night = scene.story == Story::Night;
        if borrowers.len() != if night { 2 } else { 1 } {
            panic_with_error!(&e, StageError::WrongBorrowers);
        }
        let issuer = StellarAssetClient::new(&e, &scene.fund);
        if let Some(plain) = &scene.plain {
            issuer.set_authorized(plain, &true);
        }
        for borrower in borrowers {
            issuer.set_authorized(&borrower, &true);
            issuer.mint(&borrower, &if night { SHARES } else { DAY_SHARES });
        }
    }

    /// The fund announces its dividend, and SplitProof records the value of a share before it. The
    /// date is one second away.
    pub fn announce(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::Announced);
        let ratio = (UNIT * (AFTER + AMOUNT) / AFTER) as u32;
        let date = e.ledger().timestamp() + 1;
        VaultClient::new(&e, &scene.vault).announce(&ratio, &(UNIT as u32), &date);
        OracleClient::new(&e, &scene.oracle).mark(&scene.vault);
    }

    /// The fund publishes the value of a share after the fall.
    pub fn fall(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::Fallen);
        publish(&e, &scene.feed, &scene.fund, AFTER);
    }

    /// The fund pays its dividend in new shares to whoever holds the shares: the vault, and the pool
    /// that took them as they are. The pool's `gulp`, which anyone can call, gives them to its
    /// backstop. On the quiet night the fund also publishes its value again.
    pub fn pay(e: Env, visitor: Address) {
        let scene = enter(&e, &visitor, Step::Paid);
        let issuer = StellarAssetClient::new(&e, &scene.fund);
        let vault = VaultClient::new(&e, &scene.vault);
        let held = vault.total_shares();
        let to_vault = match scene.story {
            Story::Night => held * NIGHT / ONE,
            Story::Mismatch => held * AMOUNT / AFTER / MISMATCH,
            _ => held * AMOUNT / AFTER,
        };
        issuer.mint(&scene.vault, &to_vault);
        vault.sync();
        let mut to_backstop = 0;
        if let Some(plain) = &scene.plain {
            let held = issuer.balance(plain);
            issuer.mint(plain, &(held * NIGHT / ONE));
            to_backstop = blend::Client::new(&e, plain).gulp(&scene.fund);
            publish(&e, &scene.feed, &scene.fund, UNIT);
        }
        Paid {
            visitor,
            to_vault,
            to_backstop,
        }
        .publish(&e);
    }

    /// Try to liquidate a loan in the pool with the vault, and say what the pool answered. Anyone can
    /// ask the pool directly. Here a refusal gets a receipt too.
    pub fn strike(e: Env, visitor: Address, borrower: Address) -> u32 {
        visitor.require_auth();
        let scene = load(&e, &visitor);
        let (bid, lot) = (vec![&e, scene.usdc.clone()], vec![&e, scene.vault.clone()]);
        let result = blend::Client::new(&e, &scene.guarded).try_new_auction(
            &USER_LIQUIDATION,
            &borrower,
            &bid,
            &lot,
            &PART,
        );
        let answer = match result {
            Ok(_) => WENT_THROUGH,
            Err(Ok(error)) if error.is_type(ScErrorType::Contract) => error.get_code(),
            Err(_) if price(&e, &scene) == 0 => NO_PRICE,
            Err(_) => OTHER,
        };
        Struck { visitor, answer }.publish(&e);
        answer
    }

    pub fn look(e: Env, visitor: Address) -> View {
        let scene = load(&e, &visitor);
        let vault = VaultClient::new(&e, &scene.vault);
        let credit = |pool| {
            let pool = blend::Client::new(&e, pool);
            pool.get_reserve(&scene.fund).data.backstop_credit
        };
        View {
            now: e.ledger().timestamp(),
            price: price(&e, &scene),
            oracle_status: OracleClient::new(&e, &scene.oracle).status(&scene.vault),
            vault_shares: vault.total_shares(),
            vault_tokens: vault.total_supply(),
            backstop_shares: scene.plain.as_ref().map_or(0, credit),
            scene,
        }
    }

    pub fn parts(e: Env) -> Parts {
        e.storage().instance().get(&Key::Parts).unwrap()
    }
}

fn price(e: &Env, scene: &Scene) -> i128 {
    let asset = Asset::Stellar(scene.vault.clone());
    let price = OracleClient::new(e, &scene.oracle).lastprice(&asset);
    price.map_or(0, |price| price.price)
}

fn share(e: &Env) -> Asset {
    Asset::Other(Symbol::new(e, "tFUND"))
}

/// The value of one share, for SplitProof and for the pool that asks about the shares themselves.
fn publish(e: &Env, feed: &Address, fund: &Address, value: i128) {
    let feed = FeedClient::new(e, feed);
    feed.set_price(&share(e), &value);
    feed.set_price(&Asset::Stellar(fund.clone()), &value);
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

/// Move the visitor to a step, from the one before it. The quiet night has no fall, and nobody
/// announces a crash or pays for it.
fn enter(e: &Env, visitor: &Address, to: Step) -> Scene {
    visitor.require_auth();
    let mut scene = load(e, visitor);
    let next = match (scene.step, scene.story) {
        (Step::Opened, _) => Some(Step::Approved),
        (Step::Approved, Story::Night) => Some(Step::Paid),
        (Step::Approved, Story::Crash) => Some(Step::Fallen),
        (Step::Approved, _) => Some(Step::Announced),
        (Step::Announced, _) => Some(Step::Fallen),
        (Step::Fallen, Story::Dividend | Story::Mismatch) => Some(Step::Paid),
        _ => None,
    };
    if next != Some(to) {
        panic_with_error!(e, StageError::WrongStep);
    }
    scene.step = to;
    save(e, visitor, &scene);
    scene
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
