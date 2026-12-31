use committed::{Actors, Market, MarketClient, Vote};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, Env,
};
use soroban_sdk::{xdr::ToXdr, BytesN};
fn run(protected: bool, expire: bool) {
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
                upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
                upload(&wasm("demo_feed")),
                &backstop,
                protected,
            ),
        )
    };
    let id = create();
    let c = MarketClient::new(&e, &id);
    let want = 35_000_000i128;
    c.seed();
    assert!(c.try_seed().is_err());
    assert!(c.try_draw(&people.first, &want).is_err());
    assert!(c.try_post(&48969057, &599).is_err());
    let terms = c.post(&48969057, &1100);
    assert!(c.try_post(&48969057, &1100).is_err());
    assert!(c.try_release().is_err());
    if expire {
        e.ledger().set_sequence_number(terms.expires - 450);
        assert!(c.try_draw(&people.first, &want).is_err());
        assert!(c.try_release().is_err());
        e.ledger().set_sequence_number(terms.expires);
        assert_eq!(c.release(), terms.budget);
        assert!(c.try_release().is_err());
        return;
    }
    if protected {
        assert!(c.try_draw(&people.first, &want).is_err());
        let vote = |n, t: committed::Terms| {
            let sk = SigningKey::from_bytes(&[n; 32]);
            let bytes: Vec<u8> = t.to_xdr(&e).iter().collect();
            Vote {
                key: BytesN::from_array(&e, &sk.verifying_key().to_bytes()),
                sig: BytesN::from_array(&e, &sk.sign(&bytes).to_bytes()),
            }
        };
        let a = vote(1, terms.clone());
        let b = vote(2, terms.clone());
        let mut wrong = terms.clone();
        wrong.stage = addr();
        assert!(c.try_certify(&a, &a).is_err());
        assert!(c.try_certify(&a, &vote(2, wrong)).is_err());
        assert_eq!(c.certify(&a, &b), 41868543);
        assert!(c.try_certify(&a, &b).is_err());
    }
    let x = c.draw(&people.first, &want);
    assert!(c.try_draw(&people.first, &want).is_err());
    assert!(c.try_start(&people.first).is_err());
    let y = c.draw(&people.second, &want);
    assert_eq!(x.paid, if protected { 20934270 } else { want });
    assert_eq!(y.paid, x.paid);
    assert!(y.debt <= y.cap);
    let block = c.start(&people.first);
    c.start(&people.second);
    let f = addr();
    e.ledger().set_sequence_number(block + 10);
    assert!(c.try_fill(&people.first, &f).is_err());
    let tick = if protected { 175 } else { 264 };
    e.ledger().set_sequence_number(block + tick);
    e.ledger()
        .set_timestamp(1798752100 + u64::from(tick + 1) * 5);
    assert!(c.try_fill(&people.first, &people.maker).is_err());
    let a = c.fill(&people.first, &f);
    assert!(c.try_fill(&people.first, &f).is_err());
    assert!(c.try_release().is_err());
    let b = c.fill(&people.second, &f);
    assert_eq!(b.remaining, terms.budget - a.received - b.received);
    assert_eq!(b.backstop == 0, protected);
    assert_eq!(b.returned > 0, protected);
    assert_eq!(c.release(), b.remaining);
    assert!(c.try_release().is_err());
}
#[test]
fn shared_budget() {
    run(true, false)
}
#[test]
fn control() {
    run(false, false)
}
#[test]
fn expiry_without_draw() {
    run(false, true)
}
