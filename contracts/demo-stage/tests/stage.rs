//! Runs the whole demo with the compiled contracts, and checks that every step fits in one Stellar
//! transaction. Build first: `make test` does both.

use demo_stage::{
    DemoStage, DemoStageClient, Outcome, Parts, StageError, Story, COLLATERAL, CRASH_BEFORE,
    CRASH_LOAN, CRASH_LOW, CRASH_OPEN, LOAN, NO_PRICE, SHARE_AFTER, SHARE_BEFORE, UNIT,
};
use soroban_sdk::{
    contractclient,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    Address, Bytes, BytesN, Env, IntoVal, Val, Vec,
};

const HEALTHY_LOAN: u32 = 1211;
const NOT_ENOUGH_COLLATERAL: u32 = 1205;
const IN_LIQUIDATION: u32 = 1212;
/// SplitProof's `Status` values.
const OPEN: u32 = 0;
const READY: u32 = 3;
const VALUE_MOVED: u32 = 5;
const NEW_PRICE: u32 = 11;

#[contractclient(name = "OracleClient")]
#[allow(dead_code)]
trait Oracle {
    fn reopen(e: Env, token: Address) -> soroban_sdk::Val;
}

fn upload(e: &Env, path: &str) -> BytesN<32> {
    let path = format!("{}/../../{path}", env!("CARGO_MANIFEST_DIR"));
    let wasm = std::fs::read(&path)
        .unwrap_or_else(|_| panic!("{path} is missing. Run `make build` first."));
    e.deployer()
        .upload_contract_wasm(Bytes::from_slice(e, &wasm))
}

fn built(e: &Env, name: &str) -> BytesN<32> {
    upload(e, &format!("target/wasm32v1-none/release/{name}.wasm"))
}

struct Demo<'a> {
    e: Env,
    stage: DemoStageClient<'a>,
    visitor: Address,
}

fn demo<'a>(story: Story) -> Demo<'a> {
    let e = Env::default();
    // Measure first, compare with the network's limits in `fits`.
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths();
    e.ledger().set_timestamp(1_800_000_000);
    e.ledger().set_min_persistent_entry_ttl(100_000);
    let backstop = built(&e, "demo_backstop");
    let issue = || {
        e.register_stellar_asset_contract_v2(Address::generate(&e))
            .address()
    };
    let (sndk, ibm) = (issue(), issue());
    let parts = Parts {
        dollar: built(&e, "share_token"),
        feed: built(&e, "demo_feed"),
        registry: built(&e, "share_registry"),
        oracle: built(&e, "splitproof_oracle"),
        multiply: built(&e, "demo_multiply"),
        sndk: sndk.clone(),
        ibm: ibm.clone(),
        pool: upload(&e, "vendor/blend_pool_v2.wasm"),
        backstop: e
            .deployer()
            .with_address(Address::generate(&e), BytesN::from_array(&e, &[0; 32]))
            .deploy_contract(soroban_sdk::ContractExecutable::Wasm(backstop), ()),
    };
    let stage = DemoStageClient::new(&e, &e.register(DemoStage, (parts,)));
    for stock in [&sndk, &ibm] {
        StellarAssetClient::new(&e, stock).set_admin(&stage.address);
    }
    let visitor = Address::generate(&e);
    let d = Demo { e, stage, visitor };
    d.stage.open(&d.visitor, &story);
    d.fits("open");
    d
}

impl Demo<'_> {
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
    }

    fn pass(&self, seconds: u64) {
        let now = self.e.ledger().timestamp();
        self.e.ledger().set_timestamp(now + seconds);
    }

    fn status(&self) -> u32 {
        self.stage.look(&self.visitor).oracle_status
    }

    /// Announce the split, and let the first of the two numbers change.
    fn change_one(&self) {
        self.stage.announce(&self.visitor);
        self.fits("announce");
        assert_eq!(self.status(), OPEN);
        self.pass(5);
        self.stage.change_one(&self.visitor);
        self.fits("change one");
        assert_eq!(self.stage.look(&self.visitor).guarded.price, 0);
    }

    fn change_other(&self) {
        self.pass(5);
        self.stage.change_other(&self.visitor);
        self.fits("change other");
        assert_eq!(self.status(), READY);
    }

    /// Signed the way a real wallet signs: this one call and nothing under it.
    fn sign(&self, fn_name: &'static str, args: Vec<Val>) {
        self.e.mock_auths(&[MockAuth {
            address: &self.visitor,
            invoke: &MockAuthInvoke {
                contract: &self.stage.address,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    }

    fn strike(&self) -> Outcome {
        self.sign("strike", (&self.visitor,).into_val(&self.e));
        let outcome = self.stage.strike(&self.visitor);
        self.e.mock_all_auths();
        self.fits("strike");
        outcome
    }

    /// An ordinary $500 more from each pool.
    fn borrow(&self) -> Outcome {
        let amount = 500 * UNIT;
        self.sign("borrow", (&self.visitor, amount).into_val(&self.e));
        let outcome = self.stage.borrow(&self.visitor, &amount);
        self.e.mock_all_auths();
        self.fits("borrow");
        outcome
    }

    fn reopen(&self) {
        let scene = self.stage.scene(&self.visitor).unwrap();
        OracleClient::new(&self.e, &scene.oracle).reopen(&scene.stock);
        self.fits("reopen");
        assert_eq!(self.status(), OPEN);
    }
}

#[test]
fn the_price_changes_first() {
    let d = demo(Story::PriceFirst);
    let before = d.stage.look(&d.visitor);
    assert_eq!(before.careful, before.guarded);
    assert_eq!(before.careful.price, SHARE_BEFORE);
    assert_eq!(before.careful.collateral, COLLATERAL);
    assert_eq!(before.careful.debt, LOAN);

    d.change_one();
    assert_eq!(d.status(), NEW_PRICE);
    let outcome = d.strike();
    assert_eq!((outcome.careful, outcome.guarded), (0, NO_PRICE));
    let after = d.stage.look(&d.visitor);
    assert!(after.careful.in_liquidation);
    assert!(!after.guarded.in_liquidation);
    assert_eq!(after.careful.price, SHARE_AFTER);

    d.change_other();
    d.reopen();
    assert_eq!(d.strike().guarded, HEALTHY_LOAN);
    let view = d.stage.look(&d.visitor);
    assert_eq!(view.guarded.price, 8 * SHARE_AFTER);
    // Right again, and too late.
    assert_eq!(view.careful.price, 8 * SHARE_AFTER);
    assert!(view.careful.in_liquidation);

    // Back to normal: the guarded pool lends again, and the careful one turns its borrower away.
    let ordinary = d.borrow();
    assert_eq!((ordinary.careful, ordinary.guarded), (IN_LIQUIDATION, 0));
    let debt = d.stage.look(&d.visitor).guarded.debt;
    assert!((4_500 * UNIT..4_501 * UNIT).contains(&debt));
}

#[test]
fn the_share_count_changes_first() {
    let d = demo(Story::CountFirst);
    d.change_one();
    assert_eq!(d.status(), VALUE_MOVED);
    let price = d.stage.look(&d.visitor).careful.price;
    assert_eq!(price, 8 * SHARE_BEFORE);
    let outcome = d.strike();
    assert_eq!((outcome.careful, outcome.guarded), (0, NO_PRICE));

    d.change_other();
    d.reopen();
    assert_eq!(
        d.strike(),
        Outcome {
            careful: NOT_ENOUGH_COLLATERAL,
            guarded: NOT_ENOUGH_COLLATERAL
        }
    );
    let after = d.stage.look(&d.visitor);
    // $24,000 of debt against $7,192.80 of stock.
    assert!(after.careful.debt >= 24_000 * UNIT);
    assert_eq!(after.careful.price * 10, 71_928 * UNIT / 10);
    assert!(after.guarded.debt < 4_001 * UNIT);
    assert_eq!(d.borrow().guarded, 0);
}

/// A price guard takes a crash for a wrong price, and its pool cannot liquidate.
#[test]
fn a_real_crash_goes_through() {
    let d = demo(Story::Crash);
    let before = d.stage.look(&d.visitor);
    assert_eq!(before.careful, before.guarded);
    assert_eq!(before.careful.price, CRASH_BEFORE);
    assert_eq!(before.careful.debt, CRASH_LOAN);

    d.pass(5);
    d.stage.change_one(&d.visitor);
    d.fits("crash");
    let crashed = d.stage.look(&d.visitor);
    assert_eq!(
        (crashed.careful.price, crashed.guarded.price),
        (0, CRASH_OPEN)
    );
    assert_eq!(crashed.oracle_status, OPEN);
    let outcome = d.strike();
    assert_eq!((outcome.careful, outcome.guarded), (NO_PRICE, 0));

    d.pass(5);
    d.stage.change_other(&d.visitor);
    let outcome = d.strike();
    assert_eq!(
        (outcome.careful, outcome.guarded),
        (NO_PRICE, IN_LIQUIDATION)
    );
    let after = d.stage.look(&d.visitor);
    assert_eq!((after.careful.price, after.guarded.price), (0, CRASH_LOW));
    assert!(!after.careful.in_liquidation && after.guarded.in_liquidation);
}

/// The page reads the recorded runs again days later. By then the price is too old for both pools.
#[test]
fn a_sale_that_began_goes_on_when_its_price_is_too_old() {
    let d = demo(Story::Crash);
    d.pass(5);
    d.stage.change_one(&d.visitor);
    d.strike();

    d.pass(3 * 24 * 60 * 60);
    let later = d.stage.look(&d.visitor);
    assert_eq!((later.careful.price, later.guarded.price), (0, 0));
    assert!(!later.careful.in_liquidation && later.guarded.in_liquidation);
    assert_eq!(later.share_price, CRASH_OPEN);
}

#[test]
fn nobody_announces_a_crash() {
    let d = demo(Story::Crash);
    let wrong = Err(Ok(StageError::WrongStep.into()));
    assert_eq!(d.stage.try_announce(&d.visitor), wrong);
    assert_eq!(d.stage.try_change_other(&d.visitor), wrong);
}

#[test]
fn an_ordinary_loan_has_to_wait_for_the_check() {
    let d = demo(Story::PriceFirst);
    let (careful, guarded) = (0, 0);
    assert_eq!(d.borrow(), Outcome { careful, guarded });
    d.change_one();
    assert_eq!(d.borrow().guarded, NO_PRICE);
}

#[test]
fn one_wallet_can_play_every_story() {
    let d = demo(Story::PriceFirst);
    let first = d.stage.scene(&d.visitor).unwrap();
    d.change_one();
    d.strike();

    let second = d.stage.open(&d.visitor, &Story::CountFirst);
    d.fits("open again");
    assert_ne!(first.usd, second.usd);
    assert_ne!(first.guarded, second.guarded);
    let fresh = d.stage.look(&d.visitor);
    assert_eq!(fresh.careful, fresh.guarded);
    assert_eq!(fresh.careful.debt, LOAN);

    d.change_one();
    assert_eq!(d.strike().guarded, NO_PRICE);
    d.change_other();
    d.reopen();
    assert_eq!(d.strike().guarded, NOT_ENOUGH_COLLATERAL);
}

#[test]
fn nobody_can_play_for_someone_else() {
    let d = demo(Story::PriceFirst);
    d.e.mock_auths(&[]);
    assert!(d.stage.try_open(&d.visitor, &Story::PriceFirst).is_err());
    assert!(d.stage.try_announce(&d.visitor).is_err());
    assert!(d.stage.try_strike(&d.visitor).is_err());
    assert!(d.stage.try_borrow(&d.visitor, &UNIT).is_err());
    d.e.mock_all_auths();
    d.stage.announce(&d.visitor);
    d.e.mock_auths(&[]);
    assert!(d.stage.try_change_one(&d.visitor).is_err());
    d.e.mock_all_auths();
    d.stage.change_one(&d.visitor);
    d.e.mock_auths(&[]);
    assert!(d.stage.try_change_other(&d.visitor).is_err());
}

#[test]
fn steps_in_the_wrong_order_are_refused() {
    let d = demo(Story::PriceFirst);
    let wrong = Err(Ok(StageError::WrongStep.into()));
    assert_eq!(d.stage.try_change_one(&d.visitor), wrong);
    assert_eq!(d.stage.try_change_other(&d.visitor), wrong);
    d.stage.announce(&d.visitor);
    assert_eq!(d.stage.try_announce(&d.visitor), wrong);
    assert_eq!(d.stage.try_change_other(&d.visitor), wrong);
    assert!(d.stage.try_look(&Address::generate(&d.e)).is_err());
}

#[cfg(feature = "late-demo")]
#[test]
fn late_replay_exposes_then_pauses_then_recovers() {
    let d = demo(Story::PriceFirst);
    let v = &d.visitor;
    let ask = || d.stage.borrow(v, &(100 * UNIT));
    assert!(d.stage.try_late_review(v).is_err());
    let old = d.stage.late_price(v);
    d.fits("late_price");
    assert_eq!(old.guarded.price, SHARE_AFTER);
    assert!(d.stage.try_late_report(v).is_err());
    assert_eq!(
        ask(),
        Outcome {
            careful: NOT_ENOUGH_COLLATERAL,
            guarded: NOT_ENOUGH_COLLATERAL,
        }
    );
    d.pass(120);
    let (source, at, registry, _) = d.stage.late_watch(v);
    assert_eq!(source, 8 * registry);
    assert_eq!(at, old.now);
    let hold = d.stage.late_report(v);
    d.fits("late_report");
    assert_eq!(hold.guarded.price, 0);
    assert_eq!(hold.careful.price, 8 * SHARE_AFTER);
    assert_eq!(
        ask(),
        Outcome {
            careful: 0,
            guarded: NO_PRICE
        }
    );
    d.pass(60);
    let reviewed = d.stage.late_review(v);
    d.fits("late_review");
    assert_eq!(reviewed.guarded.price, 8 * SHARE_AFTER);
    assert_eq!(
        ask(),
        Outcome {
            careful: 0,
            guarded: 0
        }
    );
}

#[cfg(feature = "missing-demo")]
#[test]
fn missing_count_expires_only_after_the_configured_age() {
    let d = demo(Story::PriceFirst);
    let v = &d.visitor;
    let (checked, _) = d.stage.count_age(v);
    let (actual, before) = d.stage.reverse_price(v);
    assert_eq!(actual * 8, before.shares_per_token);
    assert_eq!(before.guarded.price, 8 * SHARE_BEFORE);
    d.pass(60);
    assert_eq!(d.status(), OPEN);
    d.pass(1);
    let (same, expired) = d.stage.count_age(v);
    assert_eq!(checked, same);
    assert_eq!(expired.oracle_status, 9);
    assert_eq!(expired.guarded.price, 0);
    let result = d.stage.borrow(v, &(20_000 * UNIT));
    assert_eq!((result.careful, result.guarded), (0, NO_PRICE));
    let paid = d.stage.pay_back(v);
    assert_eq!(paid.guarded.debt / UNIT, 3900);
    assert_eq!(paid.careful.debt / UNIT, 24000);
    assert_eq!(paid.guarded.price, 0);
}

#[cfg(feature = "missing-demo")]
#[test]
fn before_expiry_a_missing_report_can_still_allow_the_loan() {
    let d = demo(Story::PriceFirst);
    d.stage.reverse_price(&d.visitor);
    d.pass(10);
    let result = d.stage.borrow(&d.visitor, &(20_000 * UNIT));
    assert_eq!((result.careful, result.guarded), (0, 0));
}

#[cfg(feature = "missing-demo")]
#[test]
fn missed_slot_blocks_borrow_while_confirmation_is_still_valid() {
    let d = demo(Story::PriceFirst);
    let v = &d.visitor;
    let (checked, _) = d.stage.count_age(v);
    assert_eq!(d.stage.arm_schedule(v), checked + 35);
    d.stage.reverse_price(v);
    d.pass(34);
    assert_eq!(d.status(), OPEN);
    d.pass(1);
    assert_eq!(d.status(), 13);
    let result = d.stage.borrow(v, &(20_000 * UNIT));
    assert_eq!((result.careful, result.guarded), (0, NO_PRICE));
    let paid = d.stage.pay_back(v);
    assert_eq!(paid.guarded.debt / UNIT, 3900);
    assert_eq!(paid.careful.debt / UNIT, 24000);
    d.pass(26);
    assert_eq!(d.status(), 9);
}
