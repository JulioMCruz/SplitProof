//! Runs every story of the fund's demo with the compiled contracts, and checks that each step fits in
//! one Stellar transaction. Build first: `make test` does both.

use fund_stage::{
    FundStage, FundStageClient, Parts, Scene, StageError, Story, AMOUNT, BEFORE, DAY_SHARES, NIGHT,
    NO_PRICE, SHARES, UNIT, WENT_THROUGH,
};
use soroban_sdk::{
    contractclient,
    testutils::{Address as _, IssuerFlags, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, Vec,
};

mod blend {
    #![allow(clippy::too_many_arguments)]
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}
use blend::{Client as Pool, Request};

const SUPPLY: u32 = 0;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
const HEALTHY_LOAN: u32 = 1211;
/// SplitProof's `Status` values.
const OPEN: u32 = 0;
const CLOSING: u32 = 1;
const READY: u32 = 3;

const NIGHT_LOAN: i128 = 5_000 * UNIT;
const DAY_LOAN: i128 = 10_000 * UNIT;

#[contractclient(name = "OracleClient")]
#[allow(dead_code)]
trait Oracle {
    fn reopen(e: Env, token: Address) -> soroban_sdk::Val;
}

#[contractclient(name = "VaultClient")]
#[allow(dead_code)]
trait Vault {
    fn deposit(e: Env, from: Address, shares: i128) -> i128;
    fn withdraw(e: Env, from: Address, tokens: i128) -> i128;
}

struct Demo<'a> {
    e: Env,
    stage: FundStageClient<'a>,
    fund: StellarAssetClient<'a>,
    usdc: StellarAssetClient<'a>,
    visitor: Address,
    scene: Scene,
}

fn upload(e: &Env, path: &str) -> BytesN<32> {
    let path = format!("{}/../../{path}", env!("CARGO_MANIFEST_DIR"));
    let wasm = std::fs::read(&path)
        .unwrap_or_else(|_| panic!("{path} is missing. Run `make build` first."));
    e.deployer()
        .upload_contract_wasm(Bytes::from_slice(e, &wasm))
}

fn demo<'a>(story: Story) -> Demo<'a> {
    let e = Env::default();
    // Measure first, compare with the network's limits in `fits`.
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths();
    e.ledger().set_timestamp(1_800_000_000);
    e.ledger().set_min_persistent_entry_ttl(100_000);
    let built = |name: &str| upload(&e, &format!("target/wasm32v1-none/release/{name}.wasm"));
    let backstop = built("demo_backstop");
    let fund = e.register_stellar_asset_contract_v2(Address::generate(&e));
    for flag in [
        IssuerFlags::RequiredFlag,
        IssuerFlags::RevocableFlag,
        IssuerFlags::ClawbackEnabledFlag,
    ] {
        fund.issuer().set_flag(flag);
    }
    let usdc = e.register_stellar_asset_contract_v2(Address::generate(&e));
    let parts = Parts {
        vault: built("vault"),
        feed: built("demo_feed"),
        oracle: built("splitproof_oracle"),
        pool: upload(&e, "vendor/blend_pool_v2.wasm"),
        backstop: e
            .deployer()
            .with_address(Address::generate(&e), BytesN::from_array(&e, &[0; 32]))
            .deploy_contract(soroban_sdk::ContractExecutable::Wasm(backstop), ()),
        fund: fund.address(),
        usdc: usdc.address(),
    };
    let stage = FundStageClient::new(&e, &e.register(FundStage, (parts,)));
    let fund = StellarAssetClient::new(&e, &fund.address());
    fund.set_admin(&stage.address);
    let visitor = Address::generate(&e);
    let scene = stage.open(&visitor, &story);
    let d = Demo {
        usdc: StellarAssetClient::new(&e, &usdc.address()),
        e,
        stage,
        fund,
        visitor,
        scene,
    };
    d.fits("open");
    d
}

impl<'a> Demo<'a> {
    /// Stellar's limits for one transaction on testnet, December 2026.
    fn fits(&self, step: &str) {
        let used = self.e.cost_estimate().resources();
        println!(
            "{step}: {}M instructions, {} MB, {} writes, {} bytes written",
            used.instructions / 1_000_000,
            used.mem_bytes / 1_000_000,
            used.write_entries,
            used.write_bytes
        );
        assert!(used.instructions < 400_000_000, "{step}");
        assert!(used.mem_bytes < 41_943_040, "{step}");
        assert!(used.write_entries < 200, "{step}");
        assert!(used.write_bytes < 132_096, "{step}");
        let now = self.e.ledger().timestamp();
        self.e.ledger().set_timestamp(now + 5);
    }

    fn submit(&self, pool: &Address, who: &Address, requests: &[(u32, &Address, i128)]) {
        let mut all = Vec::new(&self.e);
        for (request_type, address, amount) in requests {
            all.push_back(Request {
                request_type: *request_type,
                address: (*address).clone(),
                amount: *amount,
            });
        }
        Pool::new(&self.e, pool).submit(who, who, who, &all);
        self.fits("submit");
    }

    fn lend(&self, pool: &Address) {
        let lender = Address::generate(&self.e);
        self.usdc.mint(&lender, &(11_000 * UNIT));
        self.submit(pool, &lender, &[(SUPPLY, &self.scene.usdc, 11_000 * UNIT)]);
    }

    fn vault(&self) -> VaultClient<'a> {
        VaultClient::new(&self.e, &self.scene.vault)
    }

    fn tokens(&self, who: &Address) -> i128 {
        TokenClient::new(&self.e, &self.scene.vault).balance(who)
    }

    /// Into the vault, into the pool, and take the loan.
    fn borrow(&self, who: &Address, shares: i128, loan: i128) {
        self.vault().deposit(who, &shares);
        self.fits("deposit");
        let (vault, usdc) = (&self.scene.vault, &self.scene.usdc);
        let requests = [
            (SUPPLY_COLLATERAL, vault, self.tokens(who)),
            (BORROW, usdc, loan),
        ];
        self.submit(&self.scene.guarded, who, &requests);
    }

    /// Pay back, and go home with the shares.
    fn leave(&self, who: &Address) -> i128 {
        self.usdc.mint(who, &UNIT);
        let (vault, usdc) = (&self.scene.vault, &self.scene.usdc);
        self.submit(
            &self.scene.guarded,
            who,
            &[
                (REPAY, usdc, self.usdc.balance(who)),
                (WITHDRAW_COLLATERAL, vault, 2 * SHARES),
            ],
        );
        self.vault().withdraw(who, &self.tokens(who));
        self.fits("withdraw");
        self.fund.balance(who)
    }

    /// The loan of the day with the fall, right before it.
    fn day(&self) -> Address {
        let ana = Address::generate(&self.e);
        self.stage
            .approve(&self.visitor, &vec![&self.e, ana.clone()]);
        self.fits("approve");
        self.lend(&self.scene.guarded);
        self.borrow(&ana, DAY_SHARES, DAY_LOAN);
        assert_eq!(self.stage.strike(&self.visitor, &ana), HEALTHY_LOAN);
        ana
    }

    fn announce_and_fall(&self) {
        self.stage.announce(&self.visitor);
        self.fits("announce");
        self.stage.fall(&self.visitor);
        self.fits("fall");
        assert_eq!(self.stage.look(&self.visitor).oracle_status, CLOSING);
    }

    fn reopen(&self) {
        OracleClient::new(&self.e, &self.scene.oracle).reopen(&self.scene.vault);
        self.fits("reopen");
    }
}

#[test]
fn one_night_with_and_without_the_vault() {
    let d = demo(Story::Night);
    let plain = d.scene.plain.clone().unwrap();
    let (ana, ben) = (Address::generate(&d.e), Address::generate(&d.e));
    d.stage
        .approve(&d.visitor, &vec![&d.e, ana.clone(), ben.clone()]);
    d.fits("approve");
    d.lend(&plain);
    d.lend(&d.scene.guarded);
    let (fund, usdc) = (&d.scene.fund, &d.scene.usdc);
    let requests = [
        (SUPPLY_COLLATERAL, fund, SHARES),
        (BORROW, usdc, NIGHT_LOAN),
    ];
    d.submit(&plain, &ben, &requests);
    d.borrow(&ana, SHARES, NIGHT_LOAN);

    d.stage.pay(&d.visitor);
    d.fits("pay");
    let night = SHARES * NIGHT / 1_000_000_000_000_000_000;
    let view = d.stage.look(&d.visitor);
    assert_eq!(view.backstop_shares, night);
    assert_eq!(view.vault_shares, SHARES + night);
    // The pool never closed, and anyone can take the new shares into its price.
    assert_eq!((view.price, view.oracle_status), (UNIT, OPEN));
    d.reopen();
    assert_eq!(d.stage.look(&d.visitor).price, 10_001_132);

    d.usdc.mint(&ben, &UNIT);
    let requests = [
        (REPAY, usdc, d.usdc.balance(&ben)),
        (WITHDRAW_COLLATERAL, fund, 2 * SHARES),
    ];
    d.submit(&plain, &ben, &requests);
    assert_eq!(d.fund.balance(&ben), SHARES);
    // 1,000,113.30. The vault keeps 0.0001 shares of its first deposit.
    assert_eq!(d.leave(&ana), SHARES + night - 1_001);
}

#[test]
fn a_dividend_does_not_liquidate() {
    let d = demo(Story::Dividend);
    let ana = d.day();
    d.announce_and_fall();
    assert_eq!(d.stage.strike(&d.visitor, &ana), NO_PRICE);
    d.fits("strike");
    d.stage.pay(&d.visitor);
    d.fits("pay");
    assert_eq!(d.stage.look(&d.visitor).oracle_status, READY);
    d.reopen();
    let price = d.stage.look(&d.visitor).price;
    assert!((BEFORE..BEFORE + AMOUNT / 100).contains(&price), "{price}");
    assert_eq!(d.stage.strike(&d.visitor, &ana), HEALTHY_LOAN);
    assert_eq!(d.leave(&ana) / (UNIT / 100), 52_502);
}

#[test]
fn a_crash_does() {
    let d = demo(Story::Crash);
    let ana = d.day();
    d.stage.fall(&d.visitor);
    assert_eq!(d.stage.look(&d.visitor).oracle_status, OPEN);
    assert_eq!(d.stage.strike(&d.visitor, &ana), WENT_THROUGH);
    d.fits("strike");
}

#[test]
fn a_payment_that_does_not_explain_the_fall_gives_no_price() {
    let d = demo(Story::Mismatch);
    let ana = d.day();
    d.announce_and_fall();
    d.stage.pay(&d.visitor);
    assert_eq!(d.stage.strike(&d.visitor, &ana), NO_PRICE);
    // Paying back and going home still works.
    assert!(d.leave(&ana) > DAY_SHARES);
}

#[test]
fn nobody_can_play_for_someone_else_or_skip_a_step() {
    let d = demo(Story::Dividend);
    let wrong = Err(Ok(StageError::WrongStep.into()));
    assert_eq!(d.stage.try_pay(&d.visitor), wrong);
    assert_eq!(d.stage.try_fall(&d.visitor), wrong);
    let two = vec![&d.e, Address::generate(&d.e), Address::generate(&d.e)];
    assert_eq!(
        d.stage.try_approve(&d.visitor, &two),
        Err(Ok(StageError::WrongBorrowers.into()))
    );
    d.day();
    assert_eq!(d.stage.try_pay(&d.visitor), wrong);
    d.e.set_auths(&[]);
    assert!(d.stage.try_announce(&d.visitor).is_err());
    assert!(d.stage.try_open(&d.visitor, &Story::Crash).is_err());
    assert!(d.stage.try_strike(&d.visitor, &d.visitor).is_err());
}
