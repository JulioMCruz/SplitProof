use super::*;
use share_registry::{
    Count as SourceCount, Report as SourceReport, ShareRegistry, ShareRegistryClient,
};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec,
};

#[test]
fn retry_is_atomic_and_cannot_renew_an_obsolete_record() {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(100);
    let reporter = Address::generate(&e);
    let token = Address::generate(&e);
    let origin = String::from_str(&e, "issuer");
    let registry = ShareRegistryClient::new(
        &e,
        &e.register(ShareRegistry, (vec![&e, reporter.clone()], 1u32)),
    );
    let guard = ReportGuardClient::new(&e, &e.register(ReportGuard, ()));
    let post = |after, effective_at| {
        registry.report(
            &reporter,
            &vec![
                &e,
                SourceReport {
                    token: token.clone(),
                    count: SourceCount {
                        before: 1,
                        after,
                        effective_at,
                        origin: origin.clone(),
                    },
                },
            ],
        )
    };
    post(1, 0);
    let retry = Retry {
        token: token.clone(),
        checked: 100,
        multiplier: 1,
        effective: 0,
        origin: origin.clone(),
    };
    let attempt = |r: Retry| {
        guard
            .try_recover(&registry.address, &reporter, &110, &120, &vec![&e, r])
            .is_ok()
    };
    e.ledger().set_timestamp(119);
    assert!(!attempt(retry.clone()));
    e.ledger().set_timestamp(181);
    assert!(!attempt(retry.clone()));
    e.ledger().set_timestamp(125);
    assert!(!attempt(Retry {
        multiplier: 2,
        ..retry.clone()
    }));
    assert!(!attempt(Retry {
        checked: 99,
        ..retry.clone()
    }));
    assert!(!attempt(Retry {
        effective: 1,
        ..retry.clone()
    }));
    assert!(!attempt(Retry {
        origin: String::from_str(&e, "other"),
        ..retry.clone()
    }));
    assert!(guard
        .try_recover(
            &registry.address,
            &reporter,
            &110,
            &120,
            &vec![&e, retry.clone(), retry.clone()]
        )
        .is_err());
    assert_eq!(registry.share_info_of(&token).checked_at, 100);
    assert!(attempt(retry.clone()));
    assert_eq!(registry.share_info_of(&token).checked_at, 125);
    assert!(!attempt(retry.clone()));
    e.ledger().set_timestamp(130);
    post(8, 180);
    e.ledger().set_timestamp(150);
    let pending = Retry {
        checked: 130,
        ..retry
    };
    assert!(guard
        .try_recover(&registry.address, &reporter, &135, &145, &vec![&e, pending])
        .is_err());
    assert_eq!(registry.share_info_of(&token).next_multiplier, 8);
    assert_eq!(registry.share_info_of(&token).checked_at, 130);
}
