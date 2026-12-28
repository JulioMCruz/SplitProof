//! How often each way of pricing a stock token gets a split wrong.
//!
//! Every case is one split, one real move of the stock overnight, and one order in which the two
//! numbers change. An answer is wrong when it is more than 5% away from what a token is worth. Then
//! the stock crashes with no split around, and a good oracle has to say so.
//! `cargo test --test compare -- --nocapture` prints the table that is in the README.

extern crate std;

mod common;

use common::*;
use splitproof_oracle::Status;
use std::{println, vec::Vec};

const RATIOS: [(u32, u32); 14] = [
    (50, 1),
    (20, 1),
    (10, 1),
    (8, 1),
    (4, 1),
    (3, 1),
    (2, 1),
    (3, 2),
    (4, 3),
    (5, 4),
    (11, 10),
    (1, 4),
    (1, 10),
    (1, 25),
];
const MOVES: [i128; 7] = [-15, -10, -5, 0, 5, 10, 15];
const CRASHES: [i128; 5] = [-25, -30, -40, -50, -60];

#[derive(Clone, Copy, Debug, PartialEq)]
enum Order {
    /// The market trades new shares before the token takes the split in, and before SplitProof closes.
    PriceFirst,
    /// The feed repeats the old price, with a new timestamp, after the token took the split in.
    CountFirst,
    /// Everything goes well, and an hour later the feed goes back to the old price once.
    Relapse,
}

/// What an oracle has in front of it at one moment.
struct Moment {
    price: i128,
    /// Shares per token now, as a fraction.
    count: (i128, i128),
    /// The split took effect, and the feed published this price after that.
    after: bool,
    /// What a token is really worth.
    worth: i128,
}

#[derive(Debug, Default, PartialEq)]
struct Score {
    wrong: u32,
    by_hand: u32,
}

impl Score {
    /// Count a case once, however many wrong answers it gave.
    fn add(&mut self, wrong: bool, by_hand: bool) {
        self.wrong += wrong as u32;
        self.by_hand += by_hand as u32;
    }
}

fn is_wrong(answer: Option<i128>, worth: i128) -> bool {
    answer.is_some_and(|value| (value - worth).abs() * 20 > worth)
}

/// Give no price while the value of a token is further than `limit` percent from the last one given.
struct Breaker {
    last: i128,
    limit: i128,
}

/// A tight guard, the one in the demo and a loose one.
const LIMITS: [i128; 3] = [10, 20, 30];

impl Breaker {
    fn answer(&mut self, value: i128) -> Option<i128> {
        if (value - self.last).abs() * 100 > self.last * self.limit {
            return None;
        }
        self.last = value;
        Some(value)
    }
}

#[test]
fn compare() {
    let mut multiply = Score::default();
    let mut freeze = Score::default();
    let mut approve = Score::default();
    let mut pause = LIMITS.map(|_| Score::default());
    let mut splitproof = Score::default();
    let mut cases = 0;
    for (num, den) in RATIOS {
        for percent in MOVES {
            for order in [Order::PriceFirst, Order::CountFirst, Order::Relapse] {
                cases += 1;
                let w = world();
                let (n, d) = (num as i128, den as i128);
                let (old, worth) = (400 * USD, moved(400 * USD, percent));
                let new = worth * d / n;
                let at = w.announce(num, den);
                let mut seen: Vec<(Moment, Option<i128>)> = Vec::new();
                let mut see = |price, split: bool| {
                    w.share_price(price);
                    if w.status() == Status::Ready {
                        w.reopen();
                    }
                    let count = if split { (n, d) } else { (1, 1) };
                    let moment = Moment {
                        price,
                        count,
                        after: split,
                        worth,
                    };
                    seen.push((moment, w.token_price()));
                };
                match order {
                    Order::PriceFirst => {
                        see(new, false);
                        w.at(at);
                        see(new, true);
                    }
                    Order::CountFirst => {
                        w.at(at);
                        see(old, true);
                        see(new, true);
                    }
                    Order::Relapse => {
                        w.at(at);
                        see(new, true);
                        w.at(at + HOUR);
                        see(old, true);
                        w.at(at + 2 * HOUR);
                        see(new, true);
                    }
                }
                // Once both numbers are right, does it open by itself?
                let stuck = seen.last().unwrap().1.is_none();
                let small = [(4, 3), (5, 4), (11, 10)].contains(&(num, den));
                assert!(small || !stuck, "{num}-for-{den}, {percent}%, {order:?}");
                let any = |answer: &dyn Fn(&Moment, Option<i128>) -> Option<i128>| {
                    seen.iter()
                        .any(|(moment, ours)| is_wrong(answer(moment, *ours), moment.worth))
                };
                let live = |m: &Moment| m.price * m.count.0 / m.count.1;
                multiply.add(any(&|m, _| Some(live(m))), false);
                // Closed since the day before, and open at the first price from after the split.
                freeze.add(any(&|m, _| m.after.then(|| live(m))), false);
                // The same, and somebody looks at both numbers before it opens and every time after.
                approve.add(false, true);
                for (score, limit) in pause.iter_mut().zip(LIMITS) {
                    let mut breaker = Breaker { last: old, limit };
                    let answers: Vec<_> = seen
                        .iter()
                        .map(|(moment, _)| breaker.answer(live(moment)))
                        .collect();
                    let wrong = answers.iter().any(|answer| is_wrong(*answer, worth));
                    score.add(wrong, answers.last().unwrap().is_none());
                }
                splitproof.add(any(&|_, ours| ours), stuck);
            }
        }
    }

    // A crash is not a split. Whoever holds the price back keeps the pool from selling in time.
    let mut held = ([0; 3], 0);
    for percent in CRASHES {
        let w = world();
        let price = moved(400 * USD, percent);
        w.at(T0 + HOUR);
        w.share_price(price);
        for (held, limit) in held.0.iter_mut().zip(LIMITS) {
            let last = 400 * USD;
            *held += Breaker { last, limit }.answer(price).is_none() as u32;
        }
        held.1 += (w.token_price() != Some(price)) as u32;
    }

    println!(
        "{cases} splits, {} crashes                wrong   by hand   crashes held back",
        CRASHES.len()
    );
    for (name, score, held) in [
        ("Latest price x latest share count", &multiply, 0),
        ("Close the day before, open at the next price", &freeze, 0),
        ("The same, and a person approves", &approve, 0),
        (
            "Pause when the value jumps more than 10%",
            &pause[0],
            held.0[0],
        ),
        (
            "Pause when the value jumps more than 20%",
            &pause[1],
            held.0[1],
        ),
        (
            "Pause when the value jumps more than 30%",
            &pause[2],
            held.0[2],
        ),
        ("SplitProof", &splitproof, held.1),
    ] {
        println!(
            "{name:46} {:>5} {:>9} {held:>19}",
            score.wrong, score.by_hand
        );
    }
    assert_eq!((splitproof.wrong, splitproof.by_hand, held.1), (0, 36, 0));
    let pause = |i: usize| (pause[i].wrong, pause[i].by_hand, held.0[i]);
    assert_eq!(pause(0), (11, 85, 5));
    assert_eq!(pause(1), (22, 7, 5));
    assert_eq!(pause(2), (43, 9, 3));
    assert_eq!((multiply.wrong, freeze.wrong), (288, 190));
}
