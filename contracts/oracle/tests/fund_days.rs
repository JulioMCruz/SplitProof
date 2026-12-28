//! Every dividend that 12 WisdomTree funds have paid since 2022, with the value of a share the day
//! before and on the day. All of them have a share class on Stellar.
//!
//! Each day goes through the vault and SplitProof in every order: the value falls first, the new
//! shares arrive first, half of the shares never arrive, and the value falls with no dividend.
//! `cargo test --test fund_days -- --nocapture` prints what happened.

extern crate std;

mod common;

use common::{fund::*, *};
use splitproof_oracle::Status;
use std::{println, vec::Vec};

struct Day {
    line: &'static str,
    before: i128,
    after: i128,
    amount: i128,
}

fn days() -> Vec<Day> {
    include_str!("data/fund-dividends.txt")
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(|line| {
            let words: Vec<_> = line.split(' ').collect();
            Day {
                line,
                before: dollars(words[2]),
                after: dollars(words[3]),
                amount: dollars(words[4]),
            }
        })
        .collect()
}

const SHARES: i128 = 100_000 * UNIT;

impl Day {
    /// The shares that the fund pays the vault.
    fn paid(&self) -> i128 {
        SHARES * self.amount / self.after
    }

    /// What one vault token is worth once the dividend is in: the shares and what they became.
    fn worth(&self) -> i128 {
        self.after + self.amount
    }

    /// The dividend, in 0.01% of the value of a share.
    fn bps(&self) -> i128 {
        10_000 * self.amount / self.before
    }
}

/// The largest dividend of the list, the day after Christmas of 2025: 4.76%.
fn techx() -> Day {
    let line = "TECHX 2025-12-26";
    days()
        .into_iter()
        .find(|day| day.line.starts_with(line))
        .unwrap()
}

/// How far a price is above what a token is worth, in 0.01%. Below is the safe side for a lender.
fn above(price: i128, worth: i128) -> i128 {
    (price - worth) * 10_000 / worth
}

#[test]
fn the_value_falls_first() {
    let mut by_hand = Vec::new();
    let all = days();
    for day in &all {
        let f = fund(SHARES, day.before);
        let date = f.announce(day.before, day.after, day.amount);
        f.at(date);
        f.publish(day.after);
        // The new shares come the next day. Until then there is no price.
        assert_eq!(f.price(), None, "{}", day.line);
        f.at(date + DAY);
        f.pay(day.paid());
        if f.status() != Status::Ready {
            by_hand.push((day, f.status()));
            assert_eq!(f.price(), None, "{}", day.line);
            continue;
        }
        let off = (f.reopen() - day.worth()).abs();
        assert!(off * 100_000 <= day.worth(), "{}: {off}", day.line);
    }
    println!(
        "{} dividends, {} wait for the guardian:",
        all.len(),
        by_hand.len()
    );
    for (day, status) in &by_hand {
        println!("{} {status:?}", day.line);
    }
    assert_eq!((all.len(), by_hand.len()), (184, 0));

    // What $1,000,000 of each fund paid in 2025, on average.
    let last_year = all.iter().filter(|day| day.line.contains(" 2025-"));
    let paid: i128 = last_year
        .map(|day| 1_000_000 * USD * day.amount / day.before)
        .sum();
    let average = paid / 12;
    assert_eq!(amount(average), "36,206.67");
    let right = all.len() - by_hand.len();
    proof(
        "12 funds, all 184 dividends since 2022",
        &std::format!("${} a year to the insurance fund", amount(average)),
        &std::format!("theirs, and the right price after {right} of {}", all.len()),
    );
}

/// The new shares arrive on the day, and the feed repeats the old value with new timestamps. There is
/// no price until the value shows the dividend, or until a day has passed.
#[test]
fn the_shares_arrive_first() {
    let (mut same_day, mut next_day, mut by_hand) = (0, 0, 0);
    let all = days();
    for day in &all {
        let f = fund(SHARES, day.before);
        let date = f.announce(day.before, day.after, day.amount);
        f.at(date);
        f.pay(day.paid());
        for hour in [0, 1, 8, 16] {
            f.at(date + hour * HOUR);
            f.publish(day.before);
            assert_ne!(f.status(), Status::Ready, "{}", day.line);
            assert_eq!(f.price(), None, "{}", day.line);
        }
        // In the evening the fund publishes the value of that day.
        f.at(date + 20 * HOUR);
        f.publish(day.after);
        if f.status() == Status::Ready {
            same_day += 1;
            let off = (f.reopen() - day.worth()).abs();
            assert!(off * 100_000 <= day.worth(), "{}: {off}", day.line);
            // The feed goes back to the old value once more.
            f.at(date + 21 * HOUR);
            f.publish(day.before);
            assert_eq!(f.status(), Status::OldPrice, "{}", day.line);
            f.publish(day.after);
            assert_eq!(f.status(), Status::Open, "{}", day.line);
            continue;
        }
        f.at(date + DAY);
        if f.status() != Status::Ready {
            by_hand += 1;
            continue;
        }
        next_day += 1;
        let off = (f.reopen() - day.worth()).abs();
        assert!(off * 100_000 <= day.worth(), "{}: {off}", day.line);
    }
    println!("{same_day} open the same day, {next_day} the next, {by_hand} wait for the guardian.");
    assert_eq!((same_day, next_day, by_hand), (156, 28, 0));
}

/// Nobody marked the value before, so nothing opens on the day. The next day a dividend of 2% or less
/// opens by itself, and the three larger ones need the guardian.
#[test]
fn without_a_mark_it_waits_a_day() {
    let mut by_hand = 0;
    for day in &days() {
        let f = fund(SHARES, day.before);
        let date = f.announce_unmarked(day.before, day.after, day.amount);
        f.at(date);
        f.pay(day.paid());
        f.publish(day.after);
        f.at(date + DAY - 1);
        f.publish(day.after);
        assert_eq!(f.status(), Status::WaitingForPrice, "{}", day.line);
        f.at(date + DAY);
        match f.status() {
            Status::Ready => assert!(day.bps() <= 200, "{}", day.line),
            status => {
                assert_eq!(status, Status::NoMark, "{}", day.line);
                by_hand += 1;
            }
        }
    }
    assert_eq!(by_hand, 3);
}

/// What if the feed publishes something between the old value and the new one? The highest value that
/// opens on the day, cent by cent, says how much of a dividend can count twice.
#[test]
fn how_much_can_count_twice() {
    let (mut small, mut large) = ((0, ""), (0, ""));
    for day in &days() {
        let f = fund(SHARES, day.before);
        let date = f.announce(day.before, day.after, day.amount);
        f.at(date);
        f.pay(day.paid());
        let mut value = day.before;
        while f.status() != Status::Ready {
            value -= USD / 100;
            f.publish(value);
        }
        let twice = (above(f.reopen(), day.before), day.line);
        // Half of the dividend, and never more than the 2% that a value may move.
        assert!(twice.0 <= (day.bps() * 11 / 20 + 1).min(200), "{twice:?}");
        let worst = if day.bps() > 200 {
            &mut large
        } else {
            &mut small
        };
        *worst = twice.max(*worst);
    }
    println!("At most, in 0.01%: {small:?}, and {large:?} for a dividend over 2%.");
}

/// The day of the largest dividend. The shares are there, and the feed says the old value again and
/// again. Counting both would be 5% too much.
#[test]
fn an_old_value_with_a_new_time_is_not_the_new_value() {
    let day = techx();
    let f = fund(SHARES, day.before);
    let date = f.announce(day.before, day.after, day.amount);
    f.at(date);
    f.pay(day.paid());
    for hour in 1..=9 {
        f.at(date + hour * HOUR);
        f.publish(day.before);
        assert_eq!(f.status(), Status::WaitingForPrice);
        assert!(f.oracle.try_reopen(&f.vault.address).is_err());
        assert_eq!(f.price(), None);
    }
    f.publish(day.after);
    assert_eq!(f.price(), None);
    let price = f.reopen();
    assert_eq!(f.price(), Some(price));
    // 23.983 dollars: a share of 22.84 and the dividend of 1.143.
    assert!((price - day.worth()).abs() <= USD / 10_000, "{price}");
}

/// Somebody who sends the vault a little every hour does not keep it waiting.
#[test]
fn sending_shares_does_not_delay_it() {
    let day = techx();
    let f = fund(SHARES, day.before);
    let date = f.announce(day.before, day.after, day.amount);
    f.at(date);
    f.pay(day.paid());
    f.publish(day.after);
    f.at(date + HOUR);
    f.pay(1_000);
    assert_eq!(f.status(), Status::Ready);
    f.reopen();
    f.at(date + 2 * HOUR);
    f.pay(1_000);
    assert_eq!(f.status(), Status::Open);
}

/// Half of the shares never arrive, so they do not explain the fall.
#[test]
fn half_of_the_shares_never_arrive() {
    for day in &days() {
        let f = fund(SHARES, day.before);
        let date = f.announce(day.before, day.after, day.amount);
        f.at(date);
        f.publish(day.after);
        f.pay(day.paid() / 2);
        assert_eq!(f.status(), Status::Closing, "{}", day.line);
        // The rest comes later, and then it opens.
        f.at(date + DAY);
        f.pay(day.paid() - day.paid() / 2);
        assert_eq!(f.status(), Status::Ready, "{}", day.line);
    }
}

/// The same fall with no dividend, or one that nobody announced.
#[test]
fn a_fall_that_nobody_announced_is_served_at_once() {
    for day in &days() {
        let f = fund(SHARES, day.before);
        f.at(T0 + DAY);
        f.publish(day.after);
        assert_eq!(f.price(), Some(day.after), "{}", day.line);
    }
}

#[test]
fn how_large_they_are() {
    let count = |bps| days().iter().filter(|day| day.bps() > bps).count();
    let largest = days().iter().map(Day::bps).max().unwrap();
    assert_eq!(
        (count(100), count(200), count(300), largest),
        (48, 3, 2, 476)
    );
}
