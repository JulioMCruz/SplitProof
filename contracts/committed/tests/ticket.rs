#![cfg(feature = "ticket")]
mod common;
use committed::{MarketClient, Terms};
use soroban_sdk::{testutils::Ledger, xdr::ToXdr, BytesN, Env};

// Replay the public testnet ceremony using the same deployment IDs, ledger,
// signed terms and issuer. No ticket or certification slots are pre-populated.
fn certified(wasm: bool) -> (Env, Terms, committed::MarketBook) {
    use committed::{Market, MarketBook, Vote};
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
    let args = (
        &a.people,
        upload(&common::wasm("share_token")),
        upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
        upload(&common::wasm("demo_feed")),
        &a.backstop,
        true,
    );
    if wasm {
        let code = include_bytes!("../../../web/public/wasm/underwrite.wasm");
        e.register_at(&a.stage, code.as_slice(), args);
    } else {
        e.register_at(&a.stage, Market, args);
    }
    let c = MarketClient::new(&e, &a.stage);
    c.seed();
    assert_eq!(c.post(&a.budget, &36).to_xdr(&e), raw);
    let votes = include_bytes!("fixtures/votes.bin");
    let vote = |i: usize| Vote {
        key: BytesN::from_array(&e, votes[i..i + 32].try_into().unwrap()),
        sig: BytesN::from_array(&e, votes[i + 32..i + 96].try_into().unwrap()),
    };
    assert_eq!(c.certify(&vote(0), &vote(96)), 41868543);
    let book = MarketBook::from_xdr(
        &e,
        &Bytes::from_slice(&e, include_bytes!("fixtures/book.bin")),
    )
    .unwrap();
    (e, a, book)
}

// Produce the independent reference with the shipped binary, never SDK outputs.
#[test]
fn wasm_parity_every_basis_point() {
    use std::fmt::Write;
    let (e, a, book) = certified(true);
    let c = MarketClient::new(&e, &a.stage);
    let mut csv = String::from("shockBps,account,group,funded,ceiling\n");
    for shock in 0..=10_000 {
        let z = c.preview(&book, &shock);
        assert_eq!(z.shock, shock);
        assert_eq!(z.ledger, book.ledger);
        writeln!(
            csv,
            "{shock},{},{},{},{}",
            z.account, z.group, z.funded, z.ceiling
        )
        .unwrap();
    }
    let root = env!("CARGO_MANIFEST_DIR");
    if std::env::var_os("SPLITPROOF_EXPORT_PARITY").is_some() {
        std::fs::write(format!("{root}/../../target/parity.csv"), csv).unwrap();
    } else {
        let expected =
            std::fs::read_to_string(format!("{root}/../../web/public/parity.csv")).unwrap();
        assert!(csv == expected, "WASM preview differs from parity.csv");
    }
}

fn admitted() -> (Env, Terms, BytesN<32>) {
    let (e, a, book) = certified(false);
    let c = MarketClient::new(&e, &a.stage);
    let hash = BytesN::from_array(&e, include_bytes!("fixtures/proposal.bin"));
    let sig = BytesN::from_array(&e, include_bytes!("fixtures/signature.bin"));
    let audit = c.preview(&book, &3800);
    assert_eq!(audit.account, 19823040);
    assert_eq!(audit.group, 95256660);
    assert_eq!(audit.funded, 20934270);
    assert_eq!(audit.ceiling, audit.account);
    assert_eq!(c.preview(&book, &0).account, 88885411);
    assert_eq!(c.preview(&book, &0).ceiling, audit.funded);
    assert_eq!(c.preview(&book, &3900).ceiling, 0);
    assert!(c.try_preview(&book, &10001).is_err());
    let mut changed = book.clone();
    let mut borrower = changed.positions.get(0).unwrap();
    borrower.debt -= 1;
    changed.positions.set(0, borrower);
    assert!(c.try_preview(&changed, &3800).is_err());
    let n = 19823040;
    // Same valid signature, same stage and amount. A lender may add stress,
    // never relax the policy floor. Neither failed attempt consumes the slot.
    assert!(c.preview(&book, &3801).ceiling < n);
    let denied = c.admit(&hash, &n, &sig, &book, &3801);
    assert!(!denied.accepted);
    assert!(denied.screen.ceiling < n);
    assert!(c.try_execute(&hash, &1).is_err());
    assert!(c.try_admit(&hash, &n, &sig, &book, &3799).is_err());
    assert!(c.try_admit(&hash, &n, &sig, &changed, &3800).is_err());
    assert!(c.try_execute(&hash, &n).is_err());
    assert!(c
        .try_admit(&hash, &n, &BytesN::from_array(&e, &[0; 64]), &book, &3800)
        .is_err());
    assert!(c.try_admit(&hash, &(n + 1), &sig, &book, &3800).is_err());
    assert!(c
        .try_admit(&BytesN::from_array(&e, &[0; 32]), &n, &sig, &book, &3800)
        .is_err());
    let admitted = c.admit(&hash, &n, &sig, &book, &3800);
    assert!(admitted.accepted);
    assert_eq!(admitted.maximum, n);
    assert!(c.try_admit(&hash, &n, &sig, &book, &3800).is_err());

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
