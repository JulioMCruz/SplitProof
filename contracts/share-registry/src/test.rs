extern crate std;

use crate::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec,
};

const ONE: i128 = 1_000_000_000_000_000_000;
/// The day SanDisk split 8 for 1, at 02:45:43 UTC. It took effect at 14:30:00.
const ANNOUNCED: u64 = 1_795_142_743;
const EFFECTIVE: u64 = 1_795_185_000;

struct World<'a> {
    e: Env,
    registry: ShareRegistryClient<'a>,
    reporters: Vec<Address>,
    token: Address,
}

/// Three reporters, and two of them have to agree.
fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(ANNOUNCED);
    let reporters = Vec::from_array(&e, [(); 3].map(|_| Address::generate(&e)));
    let id = e.register(ShareRegistry, (&reporters, 2u32));
    World {
        registry: ShareRegistryClient::new(&e, &id),
        token: Address::generate(&e),
        reporters,
        e,
    }
}

impl World<'_> {
    fn count(&self, before: i128, after: i128, effective_at: u64) -> Count {
        let origin = "eip155:4663/erc20:0xB90A19fF0Af67f7779afF50A882A9CfF42446400";
        Count {
            before,
            after,
            effective_at,
            origin: String::from_str(&self.e, origin),
        }
    }

    fn say(&self, reporter: u32, count: &Count) -> Result<(), RegistryError> {
        let who = self.reporters.get_unchecked(reporter);
        self.registry
            .try_report(&who, &self.just(count))
            .map(|_| ())
            .map_err(|e| e.unwrap().try_into().unwrap())
    }

    fn just(&self, count: &Count) -> Vec<Report> {
        let (token, count) = (self.token.clone(), count.clone());
        vec![&self.e, Report { token, count }]
    }

    fn both_say(&self, count: &Count) {
        self.say(0, count).unwrap();
        self.say(1, count).unwrap();
    }

    fn info(&self) -> ShareInfo {
        self.registry.share_info_of(&self.token)
    }

    fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }
}

#[test]
fn a_split_takes_effect_by_the_clock() {
    let w = world();
    w.both_say(&w.count(ONE, ONE, 0));
    assert_eq!((w.info().multiplier, w.info().action_id), (ONE, 0));

    w.both_say(&w.count(ONE, 8 * ONE, EFFECTIVE));
    let info = w.info();
    assert_eq!((info.multiplier, info.action_id), (ONE, 0));
    assert_eq!((info.next_multiplier, info.next_action_id), (8 * ONE, 1));
    assert_eq!(info.next_effective_at, EFFECTIVE);

    w.at(EFFECTIVE - 1);
    assert_eq!(w.info().multiplier, ONE);
    w.at(EFFECTIVE);
    let info = w.info();
    assert_eq!((info.multiplier, info.action_id), (8 * ONE, 1));
    assert_eq!((info.effective_at, info.next_action_id), (EFFECTIVE, 0));
}

#[test]
fn one_reporter_is_not_enough() {
    let w = world();
    let quiet = w.count(ONE, ONE, 0);
    w.say(0, &quiet).unwrap();
    // The same reporter twice is still one.
    w.say(0, &quiet).unwrap();
    assert!(w.registry.try_share_info_of(&w.token).is_err());
    w.say(1, &quiet).unwrap();

    // One of them alone cannot announce a split, however often it tries.
    for _ in 0..3 {
        w.say(2, &w.count(ONE, 100 * ONE, EFFECTIVE)).unwrap();
    }
    assert_eq!(w.info().next_action_id, 0);
}

#[test]
fn the_last_confirmation_is_the_one_enough_reporters_reached() {
    let w = world();
    let split = w.count(ONE, 8 * ONE, EFFECTIVE);
    w.both_say(&split);
    w.at(ANNOUNCED + 600);
    w.say(0, &split).unwrap();
    // The second one still spoke ten minutes ago.
    assert_eq!(w.info().checked_at, ANNOUNCED);
    w.at(ANNOUNCED + 700);
    w.say(2, &split).unwrap();
    assert_eq!(w.info().checked_at, ANNOUNCED + 600);
}

#[test]
fn after_the_split_nobody_has_to_remember_the_old_count() {
    let w = world();
    w.both_say(&w.count(ONE, 8 * ONE, EFFECTIVE));
    w.at(EFFECTIVE + 60);
    // The token now answers 8 to everything, and that confirms the same change.
    w.both_say(&w.count(8 * ONE, 8 * ONE, EFFECTIVE));
    let info = w.info();
    assert_eq!((info.multiplier, info.action_id), (8 * ONE, 1));
    assert_eq!(info.checked_at, EFFECTIVE + 60);
}

#[test]
fn a_token_can_be_added_after_its_split() {
    let w = world();
    w.at(EFFECTIVE + 60);
    w.both_say(&w.count(8 * ONE, 8 * ONE, EFFECTIVE));
    let info = w.info();
    assert_eq!((info.multiplier, info.effective_at), (8 * ONE, EFFECTIVE));
}

#[test]
fn a_correction_keeps_the_number_of_the_change() {
    let w = world();
    w.both_say(&w.count(ONE, 4 * ONE, EFFECTIVE));
    w.both_say(&w.count(ONE, 8 * ONE, EFFECTIVE));
    let info = w.info();
    assert_eq!((info.next_multiplier, info.next_action_id), (8 * ONE, 1));
    // Brought forward, it is still the same one.
    w.at(ANNOUNCED + 60);
    w.both_say(&w.count(ONE, 8 * ONE, ANNOUNCED + 60));
    let info = w.info();
    assert_eq!((info.multiplier, info.action_id), (8 * ONE, 1));

    w.both_say(&w.count(8 * ONE, 16 * ONE, EFFECTIVE));
    assert_eq!(w.info().next_action_id, 2);
}

#[test]
fn a_cancelled_split_leaves_no_trace() {
    let w = world();
    w.both_say(&w.count(ONE, ONE, 0));
    let quiet = w.info();
    w.both_say(&w.count(ONE, 8 * ONE, EFFECTIVE));
    w.both_say(&w.count(ONE, ONE, ANNOUNCED));
    assert_eq!(w.info(), quiet);
    // The next one gets another number, so nothing recorded for this one counts for it.
    w.both_say(&w.count(ONE, 8 * ONE, EFFECTIVE));
    assert_eq!(w.info().next_action_id, 2);
}

#[test]
fn a_late_report_shows_as_a_change_in_the_past() {
    let w = world();
    w.both_say(&w.count(ONE, ONE, 0));
    w.at(EFFECTIVE + 3_600);
    w.both_say(&w.count(8 * ONE, 8 * ONE, EFFECTIVE));
    let info = w.info();
    assert_eq!((info.multiplier, info.action_id), (8 * ONE, 1));
    assert_eq!(info.effective_at, EFFECTIVE);
}

#[test]
fn a_missed_change_is_not_papered_over() {
    let w = world();
    w.both_say(&w.count(ONE, ONE, 0));
    let next = w.count(8 * ONE, 16 * ONE, EFFECTIVE);
    w.say(0, &next).unwrap();
    assert_eq!(w.say(1, &next), Err(RegistryError::MissedChange));
    assert_eq!(w.info().multiplier, ONE);
}

#[test]
fn numbers_from_another_token_do_not_count_as_the_same() {
    let w = world();
    let split = w.count(ONE, 8 * ONE, EFFECTIVE);
    let elsewhere = Count {
        origin: String::from_str(&w.e, "eip155:1/erc20:0x00"),
        ..split.clone()
    };
    w.say(0, &split).unwrap();
    w.say(1, &elsewhere).unwrap();
    assert!(w.registry.try_share_info_of(&w.token).is_err());
}

#[test]
fn only_reporters_report_and_only_sensible_numbers() {
    let w = world();
    let split = w.count(ONE, 8 * ONE, EFFECTIVE);
    let stranger = Address::generate(&w.e);
    let refused = w.registry.try_report(&stranger, &w.just(&split));
    assert_eq!(refused, Err(Ok(RegistryError::NotAReporter.into())));

    for bad in [
        w.count(0, ONE, 0),
        w.count(ONE, -ONE, 0),
        // Milliseconds where seconds belong.
        w.count(ONE, 8 * ONE, EFFECTIVE * 1_000),
    ] {
        assert_eq!(w.say(0, &bad), Err(RegistryError::InvalidCount));
    }

    w.e.set_auths(&[]);
    let unsigned = w
        .registry
        .try_report(&w.reporters.get_unchecked(0), &w.just(&split));
    assert!(unsigned.is_err());
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn the_same_reporter_cannot_be_counted_twice() {
    let e = Env::default();
    let one = Address::generate(&e);
    e.register(ShareRegistry, (vec![&e, one.clone(), one], 2u32));
}

#[test]
fn many_tokens_are_read_at_once() {
    let w = world();
    let other = Address::generate(&w.e);
    let count = w.count(8 * ONE, 8 * ONE, 0);
    let reports = vec![
        &w.e,
        Report {
            token: w.token.clone(),
            count: w.count(ONE, ONE, 0),
        },
        Report {
            token: other.clone(),
            count,
        },
    ];
    for reporter in w.reporters.iter().take(2) {
        w.registry.report(&reporter, &reports);
    }
    let infos = w.registry.share_infos(&vec![&w.e, w.token.clone(), other]);
    let counts: std::vec::Vec<_> = infos.iter().map(|i| i.multiplier / ONE).collect();
    assert_eq!(counts, [1, 8]);
}
