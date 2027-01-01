#![cfg(feature = "ticket")]
mod common;
use committed::{MarketClient, Ticket};
use soroban_sdk::{testutils::Ledger, xdr::ToXdr, BytesN};

// The real issuer key is never available to the tests. First reject an
// unsigned ticket, then isolate the execution path using a seeded test state.
#[test]
fn signed_only_once() {
    let (e, id, actors) = common::setup(true);
    e.mock_all_auths();
    let c = MarketClient::new(&e, &id);
    c.seed();
    let a = c.post(&48969057, &1100);
    let hash = BytesN::from_array(&e, &[3; 32]);
    let n = 19823040;
    assert!(c.try_execute(&hash, &n).is_err());
    e.as_contract(&id, || e.storage().instance().set(&2u32, &41868543i128));
    assert!(c
        .try_admit(&hash, &n, &BytesN::from_array(&e, &[0; 64]))
        .is_err());
    assert!(c.try_execute(&hash, &n).is_err());
    let ticket = Ticket {
        terms: e.crypto().sha256(&a.clone().to_xdr(&e)).into(),
        proposal: hash.clone(),
        maximum: n,
    };
    e.as_contract(&id, || e.storage().instance().set(&30u32, &ticket));
    assert_eq!(c.execute(&BytesN::from_array(&e, &[7; 32]), &n), -3);
    assert_eq!(c.execute(&hash, &0), -1);
    assert_eq!(c.execute(&hash, &(n + 1)), -1);
    assert_eq!(c.execute(&hash, &n), n);
    assert_eq!(c.execute(&hash, &n), -2);
    assert!(c.repay(&actors.first, &22000000) >= n);
    assert_eq!(c.execute(&hash, &n), -2);
    e.ledger().set_sequence_number(a.expires);
    assert_eq!(c.release(), a.budget);
}
#[test]
fn renewal_and_deadline_void_unspent_ticket() {
    for renew in [true, false] {
        let (e, id, _) = common::setup(true);
        e.mock_all_auths();
        let c = MarketClient::new(&e, &id);
        c.seed();
        let a = c.post(&48969057, &1100);
        let hash = BytesN::from_array(&e, &[2; 32]);
        let ticket = Ticket {
            terms: e.crypto().sha256(&a.clone().to_xdr(&e)).into(),
            proposal: hash.clone(),
            maximum: 19823040,
        };
        e.as_contract(&id, || e.storage().instance().set(&30u32, &ticket));
        if renew {
            c.renew(&(a.expires + 1));
        } else {
            e.ledger().set_sequence_number(a.expires - 450);
        }
        assert_eq!(c.execute(&hash, &19823040), -4);
    }
}
