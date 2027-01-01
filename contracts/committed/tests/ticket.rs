#![cfg(feature = "ticket")]
mod common;
use committed::{MarketClient, Terms};
use soroban_sdk::{testutils::Ledger, xdr::ToXdr, BytesN, Env};

// Replay the public testnet ceremony using the same deployment IDs, ledger,
// signed terms and issuer. No ticket or certification slots are pre-populated.
fn admitted() -> (Env, Terms, BytesN<32>) {
    use committed::{Market, Vote};
    use soroban_sdk::{xdr::FromXdr, Bytes};
    let (e, _, _) = common::setup(true);
    e.mock_all_auths();
    let raw = Bytes::from_slice(&e, include_bytes!("fixtures/terms.bin"));
    let a = Terms::from_xdr(&e, &raw).unwrap();
    e.ledger().set_sequence_number(a.expires - 36);
    e.ledger().set_timestamp(1798765583);
    let upload = |bin: &[u8]| {
        e.deployer()
            .upload_contract_wasm(Bytes::from_slice(&e, bin))
    };
    e.register_at(&a.backstop, common::wasm("demo_backstop").as_slice(), ());
    e.register_at(
        &a.stage,
        Market,
        (
            &a.people,
            upload(&common::wasm("share_token")),
            upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
            upload(&common::wasm("demo_feed")),
            &a.backstop,
            true,
        ),
    );
    let c = MarketClient::new(&e, &a.stage);
    c.seed();
    assert_eq!(c.post(&a.budget, &36).to_xdr(&e), raw);
    let votes = include_bytes!("fixtures/votes.bin");
    let vote = |i: usize| Vote {
        key: BytesN::from_array(&e, votes[i..i + 32].try_into().unwrap()),
        sig: BytesN::from_array(&e, votes[i + 32..i + 96].try_into().unwrap()),
    };
    assert_eq!(c.certify(&vote(0), &vote(96)), 41868543);
    let hash = BytesN::from_array(&e, include_bytes!("fixtures/proposal.bin"));
    let sig = BytesN::from_array(&e, include_bytes!("fixtures/signature.bin"));
    let n = 19823040;
    assert!(c.try_execute(&hash, &n).is_err());
    assert!(c
        .try_admit(&hash, &n, &BytesN::from_array(&e, &[0; 64]))
        .is_err());
    assert!(c.try_admit(&hash, &(n + 1), &sig).is_err());
    assert!(c
        .try_admit(&BytesN::from_array(&e, &[0; 32]), &n, &sig)
        .is_err());
    assert_eq!(c.admit(&hash, &n, &sig).maximum, n);
    assert!(c.try_admit(&hash, &n, &sig).is_err());

    (e, a, hash)
}
#[test]
fn admit_real_issuer_and_draw_with_both_witnesses() {
    let (e, a, hash) = admitted();
    let c = MarketClient::new(&e, &a.stage);
    let n = 19823040;
    assert_eq!(c.execute(&BytesN::from_array(&e, &[7; 32]), &n), -3);
    assert_eq!(c.execute(&hash, &0), -1);
    assert_eq!(c.execute(&hash, &(n + 1)), -1);
    assert_eq!(c.execute(&hash, &n), n);
    assert_eq!(c.execute(&hash, &n), -2);
    assert!(c.repay(&a.people.first, &22000000) >= n);
    assert_eq!(c.execute(&hash, &n), -2);
    e.ledger().set_sequence_number(a.expires);
    assert_eq!(c.release(), a.budget);
}
#[test]
fn renewal_and_deadline_void_unspent_ticket() {
    for renew in [true, false] {
        let (e, a, hash) = admitted();
        let c = MarketClient::new(&e, &a.stage);
        if renew {
            c.renew(&(a.expires + 1));
        } else {
            e.ledger().set_sequence_number(a.expires - 10);
        }
        assert_eq!(c.execute(&hash, &19823040), -4);
    }
}
#[test]
fn partial_draw_consumes_the_entire_authorization() {
    let (e, a, hash) = admitted();
    let c = MarketClient::new(&e, &a.stage);
    assert_eq!(c.execute(&hash, &10000000), 10000000);
    assert_eq!(c.execute(&hash, &9823040), -2);
}
