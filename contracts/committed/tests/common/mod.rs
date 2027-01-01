use committed::{Actors, Market};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, Env,
};
// Clippy runs before make build in CI. Load generated fixtures only at test time.
pub fn wasm(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/../../target/wasm32v1-none/release/{name}.wasm",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("run make build first")
}

pub fn setup(protected: bool) -> (Env, Address, Actors) {
    let e = Env::default();

    e.cost_estimate().budget().reset_unlimited();
    e.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    e.ledger().set_sequence_number(40000);
    e.ledger().set_timestamp(1798752100);
    e.ledger().set_min_persistent_entry_ttl(100000);
    let upload = |bin: &[u8]| {
        e.deployer()
            .upload_contract_wasm(Bytes::from_slice(&e, bin))
    };

    let addr = || Address::generate(&e);
    let people = Actors {
        first: addr(),
        second: addr(),
        lender: addr(),
        maker: addr(),
    };
    let backstop = e.register(wasm("demo_backstop").as_slice(), ());
    let create = || {
        e.register(
            Market,
            (
                &people,
                upload(&wasm("share_token")),
                upload(include_bytes!("../../../../vendor/blend_pool_v2.wasm")),
                upload(&wasm("demo_feed")),
                &backstop,
                protected,
            ),
        )
    };
    let id = create();

    (e, id, people)
}
