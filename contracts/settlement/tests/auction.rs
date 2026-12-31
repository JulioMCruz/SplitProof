use settlement::{Settlement, Trial, TrialClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, Env,
};
fn run(protected: bool, tick: u32) -> Settlement {
    let e = Env::default();
    e.mock_all_auths();
    e.cost_estimate().budget().reset_unlimited();
    e.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    e.ledger().set_sequence_number(40000);
    e.ledger().set_timestamp(1798752100);
    e.ledger().set_min_persistent_entry_ttl(100000);
    let wasm = |name: &str| {
        std::fs::read(format!(
            "{}/../../target/wasm32v1-none/release/{name}.wasm",
            env!("CARGO_MANIFEST_DIR")
        ))
        .expect("run make build first")
    };
    let upload = |bin: &[u8]| {
        e.deployer()
            .upload_contract_wasm(Bytes::from_slice(&e, bin))
    };
    let user = Address::generate(&e);
    let backstop = e.register(wasm("demo_backstop").as_slice(), ());
    let trial = e.register(
        Trial,
        (
            &user,
            upload(&wasm("share_token")),
            upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
            upload(&wasm("demo_feed")),
            backstop,
            protected,
        ),
    );
    let c = TrialClient::new(&e, &trial);
    let a = c.lend();
    assert_eq!(a.principal, if protected { 41868543 } else { 70000000 });
    let start = c.shock();
    let fill = Address::generate(&e);
    e.ledger().set_sequence_number(start + 10);
    assert!(c.try_settle(&fill).is_err());
    e.ledger().set_sequence_number(start + tick);
    e.ledger()
        .set_timestamp(1798752100 + 5 * u64::from(tick + 1));
    let r = c.settle(&fill);
    assert_eq!(r.borrower_debt, 0);
    assert_eq!(r.cash_after - r.cash_before, r.usd_paid);
    assert!(r.usd_paid <= r.received);
    assert!(c.try_settle(&fill).is_err());
    r
}
#[test]
fn protective_lot_is_smaller() {
    let r = run(true, 175);
    assert_eq!(r.residual, 0);
    assert!(r.borrower_shares > 0);
    assert!(r.usd_paid >= 41868543);
}
#[test]
fn late_bid_moves_debt_to_backstop() {
    let r = run(false, 264);
    assert!(r.residual > 21_000_000);
    assert_eq!(r.borrower_shares, 0);
    assert_eq!(r.received, 48969057);
}
#[test]
fn later_fills_can_still_create_shortfalls() {
    assert!(run(true, 205).residual > 0);
}
