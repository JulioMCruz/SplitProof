//! Every split that the 47 stocks on Stellar have really had, with the move the stock made that night.
//! `cd web && npm run split-history` reads the list again.
//!
//! In each one the feed first repeats the price for the old shares, then gives the one for the new
//! shares, and an hour later it goes back to the old one once. The closest rival goes through the
//! same: it multiplies the latest price by the latest share count, and pauses on a jump of 20%.
//! `cargo test --test real_splits -- --nocapture` prints the ones that need the guardian.

extern crate std;

mod common;

use common::*;
use splitproof_oracle::Status;
use std::{println, vec::Vec};

struct Split {
    line: &'static str,
    new: u32,
    old: u32,
    /// How far the stock itself moved, in 0.01%.
    move_bps: i128,
}

fn splits() -> Vec<Split> {
    include_str!("data/splits.txt")
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(|line| {
            let words: Vec<_> = line.split(' ').collect();
            Split {
                line,
                new: words[2].parse().unwrap(),
                old: words[3].parse().unwrap(),
                move_bps: words[4].parse().unwrap(),
            }
        })
        .collect()
}

/// Never more than 5% away from what a token is worth.
fn is_wrong(value: i128, worth: i128) -> bool {
    (value - worth).abs() * 20 > worth
}

/// Does a pause on jumps of 20% let a wrong value through?
fn guard_is_wrong(last: i128, values: [i128; 4], worth: i128) -> bool {
    let mut last = last;
    values.into_iter().any(|value| {
        let passes = (value - last).abs() * 100 <= last * 20;
        if passes {
            last = value;
        }
        passes && is_wrong(value, worth)
    })
}

#[test]
fn every_split_these_stocks_have_had() {
    let mut by_hand = Vec::new();
    let (mut guard_wrong, mut latest_wrong) = (0, 0);
    let all = splits();
    for split in &all {
        let w = world();
        let before = 400 * USD;
        let worth = before * (10_000 + split.move_bps) / 10_000;
        let after = worth * split.old as i128 / split.new as i128;
        // Give the feed a price, reopen if the numbers add up, and look at what a pool would see.
        let see = |price| {
            w.share_price(price);
            if w.status() == Status::Ready {
                w.reopen();
            }
            let seen = w.token_price();
            let wrong = seen.is_some_and(|value| is_wrong(value, worth));
            assert!(!wrong, "{}: {seen:?} instead of {worth}", split.line);
            seen.is_some()
        };
        let at = w.split(split.new, split.old);
        see(before);
        let opened = see(after);
        w.at(at + HOUR);
        see(before);
        w.at(at + 2 * HOUR);
        assert_eq!(see(after), opened, "{}", split.line);
        let repeated = before * split.new as i128 / split.old as i128;
        guard_wrong += guard_is_wrong(before, [repeated, worth, repeated, worth], worth) as u32;
        latest_wrong += is_wrong(repeated, worth) as u32;
        if !opened {
            by_hand.push(split);
        }
    }
    println!("{} splits, {} need the guardian:", all.len(), by_hand.len());
    for split in &by_hand {
        println!("{}", split.line);
    }
    println!("A pause on jumps of 20% is wrong in {guard_wrong}.");
    assert_eq!((all.len(), by_hand.len(), guard_wrong), (85, 9, 5));
    // The other three are so small that the old price is less than 5% away.
    assert_eq!(latest_wrong, 82);
    let alone = all.len() - by_hand.len();
    proof(
        "85 splits, stock dividends and a spin-off",
        &std::format!(
            "price times shares is wrong in {latest_wrong} of {}",
            all.len()
        ),
        &std::format!("0 wrong: {alone} open alone, {} wait", by_hand.len()),
    );
}
