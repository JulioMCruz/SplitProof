//! Runs the whole demo with the compiled contracts, and checks that every step fits in one Stellar
//! transaction. Build first: `make test` does both.

use demo_stage::{DemoStage, DemoStageClient, Outcome, Parts, COLLATERAL, LOAN, NO_PRICE, UNIT};
use soroban_sdk::{
    contractclient,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    Address, Bytes, BytesN, Env, IntoVal, Val, Vec,
};

const HEALTHY_LOAN: u32 = 1211;
const NOT_ENOUGH_COLLATERAL: u32 = 1205;
const IN_LIQUIDATION: u32 = 1212;
/// SplitProof's `Status` values.
const OPEN: u32 = 0;
const CLOSING: u32 = 1;
const WAITING_FOR_PRICE: u32 = 2;
const READY: u32 = 3;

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

fn demo<'a>() -> Demo<'a> {
    let e = Env::default();
    // Measure first, compare with the network's limits in `fits`.
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths();
    e.ledger().set_timestamp(1_800_000_000);
    e.ledger().set_min_persistent_entry_ttl(100_000);
    let backstop = built(&e, "demo_backstop");
    let parts = Parts {
        token: built(&e, "share_token"),
        feed: built(&e, "demo_feed"),
        oracle: built(&e, "splitproof_oracle"),
        pool: upload(&e, "vendor/blend_pool_v2.wasm"),
        backstop: e
            .deployer()
            .with_address(Address::generate(&e), BytesN::from_array(&e, &[0; 32]))
            .deploy_contract(soroban_sdk::ContractExecutable::Wasm(backstop), ()),
    };
    let stage = DemoStageClient::new(&e, &e.register(DemoStage, (parts,)));
    let visitor = Address::generate(&e);
    let d = Demo { e, stage, visitor };
    d.stage.open(&d.visitor);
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

    /// Announce, wait, and publish the new price of a share.
    fn split(&self, num: u32, den: u32) {
        self.stage.announce(&self.visitor, &num, &den, &30);
        self.fits("announce");
        assert_eq!(self.status(), OPEN);
        self.pass(20);
        assert_eq!(self.status(), CLOSING);
        self.pass(10);
        assert_eq!(self.status(), WAITING_FOR_PRICE);
        self.pass(5);
        self.stage.publish(&self.visitor);
        self.fits("publish");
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
fn split() {
    let d = demo();
    let before = d.stage.look(&d.visitor);
    assert_eq!(before.plain, before.guarded);
    assert_eq!(before.plain.collateral, COLLATERAL);
    assert_eq!(before.plain.debt, LOAN);
    assert_eq!(before.cash, 2 * LOAN);

    d.split(4, 1);
    let outcome = d.strike();
    assert_eq!((outcome.plain, outcome.guarded), (0, NO_PRICE));
    let after = d.stage.look(&d.visitor);
    assert!(after.plain.in_liquidation);
    assert!(!after.guarded.in_liquidation);
    assert_eq!(after.plain.price, 100 * UNIT);
    assert_eq!(after.guarded.price, 0);

    d.reopen();
    assert_eq!(d.strike().guarded, HEALTHY_LOAN);
    let price = d.stage.look(&d.visitor).guarded.price;
    assert_eq!(price, 400 * UNIT);

    // Back to normal: the guarded pool lends again, and the plain one turns its borrower away.
    let ordinary = d.borrow();
    assert_eq!((ordinary.plain, ordinary.guarded), (IN_LIQUIDATION, 0));
    let debt = d.stage.look(&d.visitor).guarded.debt;
    assert!((2_500 * UNIT..2_501 * UNIT).contains(&debt));
}

#[test]
fn an_ordinary_loan_has_to_wait_for_the_check() {
    let d = demo();
    assert_eq!(
        d.borrow(),
        Outcome {
            plain: 0,
            guarded: 0
        }
    );
    d.split(4, 1);
    assert_eq!(d.borrow().guarded, NO_PRICE);
    d.reopen();
    let price = d.stage.look(&d.visitor).guarded.price;
    assert_eq!(price, 400 * UNIT);
}

#[test]
fn reverse_split() {
    let d = demo();
    d.split(1, 10);
    let outcome = d.strike();
    assert_eq!((outcome.plain, outcome.guarded), (0, NO_PRICE));
    d.reopen();
    assert_eq!(d.strike().guarded, NOT_ENOUGH_COLLATERAL);
    let after = d.stage.look(&d.visitor);
    assert!(after.plain.debt >= 22_000 * UNIT);
    assert!(after.guarded.debt < 2_001 * UNIT);
    assert_eq!(d.borrow().guarded, 0);
}

#[test]
fn one_wallet_can_play_both_stories() {
    let d = demo();
    let first = d.stage.scene(&d.visitor).unwrap();
    d.split(4, 1);
    d.strike();

    let second = d.stage.open(&d.visitor);
    d.fits("open again");
    assert_ne!(first.stock, second.stock);
    assert_ne!(first.guarded, second.guarded);
    let fresh = d.stage.look(&d.visitor);
    assert_eq!(fresh.plain, fresh.guarded);
    assert_eq!((fresh.plain.debt, fresh.cash), (LOAN, 2 * LOAN));
    assert_eq!(fresh.effective_at, 0);

    d.split(1, 10);
    assert_eq!(d.strike().guarded, NO_PRICE);
    d.reopen();
    assert_eq!(d.strike().guarded, NOT_ENOUGH_COLLATERAL);
}

#[test]
fn nobody_can_play_for_someone_else() {
    let d = demo();
    d.e.mock_auths(&[]);
    assert!(d.stage.try_open(&d.visitor).is_err());
    assert!(d.stage.try_announce(&d.visitor, &4, &1, &30).is_err());
    assert!(d.stage.try_publish(&d.visitor).is_err());
    assert!(d.stage.try_strike(&d.visitor).is_err());
    assert!(d.stage.try_borrow(&d.visitor, &UNIT).is_err());
}

#[test]
fn steps_in_the_wrong_order_are_refused() {
    let d = demo();
    assert!(d.stage.try_publish(&d.visitor).is_err());
    assert!(d.stage.try_strike(&d.visitor).is_err());
    assert!(d.stage.try_look(&Address::generate(&d.e)).is_err());
}
