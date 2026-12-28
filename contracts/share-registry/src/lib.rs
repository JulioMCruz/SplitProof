//! Share counts for assets that cannot tell their own.
//!
//! A classic Stellar asset is a name, an issuer and balances. When it stands for a stock token that
//! lives on another network, the number of shares in it is only written there. This contract keeps
//! that number on Stellar, with where it came from, so anybody can compare the two.
//!
//! A fixed set of reporters copies it over, and a change counts once enough of them say the same.
//! They repeat it from time to time: `checked_at` tells how long ago enough of them last agreed.
//! Nobody can change the reporters. A different set is a different contract.
//!
//! What a reporter copies is what an ERC-8056 token announces: the share count before a change, the
//! one after it, and the second it takes effect.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, String, Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;
/// Nobody announces a change further ahead. A date in milliseconds is caught here.
const FURTHEST: u64 = 366 * 86_400;

const NONE: Change = Change {
    id: 0,
    shares: 0,
    effective_at: 0,
};

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RegistryError {
    /// Every reporter once, and a threshold between one and all of them.
    InvalidReporters = 1,
    NotAReporter = 2,
    /// Share counts are above zero, and dates are in seconds.
    InvalidCount = 3,
    /// The report starts from another share count than the one on record. A change was missed.
    MissedChange = 4,
    NotReported = 5,
}

/// What a reporter read on the token's own network. Share counts have 18 decimals.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Count {
    /// Shares per token before the latest change.
    pub before: i128,
    /// Shares per token from `effective_at` on.
    pub after: i128,
    /// Unix time in seconds. Zero when there never was a change.
    pub effective_at: u64,
    /// The token it was read from, as a CAIP-19 name: `eip155:4663/erc20:0x...`.
    pub origin: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    pub token: Address,
    pub count: Count,
}

/// The same answer a token with its own share count gives. Zeros mean "none".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareInfo {
    pub multiplier: i128,
    pub action_id: u32,
    pub effective_at: u64,
    pub next_action_id: u32,
    pub next_multiplier: i128,
    pub next_effective_at: u64,
    pub checked_at: u64,
}

/// One change of the share count. `id` 0 means there is none.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Change {
    pub id: u32,
    pub shares: i128,
    pub effective_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vote {
    pub reporter: Address,
    pub count: Count,
    pub at: u64,
}

/// Everything known about one token.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    /// What enough reporters agreed on last.
    pub agreed: Count,
    /// The change in effect. It has zero shares until enough reporters agree for the first time.
    pub last: Change,
    pub next: Change,
    /// How many changes were announced so far. A number is never used again, not even after a change
    /// is called off.
    pub changes: u32,
    /// The latest word of each reporter, from the oldest to the newest.
    pub votes: Vec<Vote>,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Reporters,
    Threshold,
    Record(Address),
}

#[contractevent(topics = ["count_changed"])]
pub struct CountChanged {
    #[topic]
    pub token: Address,
    pub count: Count,
}

#[contract]
pub struct ShareRegistry;

#[contractimpl]
impl ShareRegistry {
    /// `threshold` is how many reporters have to say the same.
    pub fn __constructor(e: Env, reporters: Vec<Address>, threshold: u32) {
        let repeated =
            (1..reporters.len()).any(|i| reporters.slice(..i).contains(reporters.get_unchecked(i)));
        if threshold == 0 || threshold > reporters.len() || repeated {
            panic_with_error!(&e, RegistryError::InvalidReporters);
        }
        e.storage().instance().set(&Key::Reporters, &reporters);
        e.storage().instance().set(&Key::Threshold, &threshold);
    }

    /// Say what each token's own network says. Repeating the same numbers confirms them.
    pub fn report(e: Env, reporter: Address, reports: Vec<Report>) {
        reporter.require_auth();
        if !Self::reporters(e.clone()).contains(&reporter) {
            panic_with_error!(&e, RegistryError::NotAReporter);
        }
        for Report { token, count } in reports {
            let now = e.ledger().timestamp();
            if count.before <= 0 || count.after <= 0 || count.effective_at > now + FURTHEST {
                panic_with_error!(&e, RegistryError::InvalidCount);
            }
            let mut record = load(&e, &token).unwrap_or_else(|| Record {
                agreed: count.clone(),
                last: NONE,
                next: NONE,
                changes: 0,
                votes: Vec::new(&e),
            });
            if let Some(mine) = record.votes.iter().position(|v| v.reporter == reporter) {
                record.votes.remove(mine as u32);
            }
            record.votes.push_back(Vote {
                reporter: reporter.clone(),
                count: count.clone(),
                at: now,
            });
            let known = record.last.shares > 0 && same(&record.agreed, &count, now);
            if !known && confirmed_at(&e, &record.votes, &count).is_some() {
                agree(&e, &mut record, count.clone());
                CountChanged {
                    token: token.clone(),
                    count,
                }
                .publish(&e);
            }
            let key = Key::Record(token);
            let store = e.storage().persistent();
            store.set(&key, &record);
            store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        e.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Shares per token, the last change and the next one.
    pub fn share_info_of(e: Env, token: Address) -> ShareInfo {
        let Some(mut record) = load(&e, &token).filter(|record| record.last.shares > 0) else {
            panic_with_error!(&e, RegistryError::NotReported);
        };
        follow_the_clock(&e, &mut record);
        ShareInfo {
            multiplier: record.last.shares,
            action_id: record.last.id,
            effective_at: record.last.effective_at,
            next_action_id: record.next.id,
            next_multiplier: record.next.shares,
            next_effective_at: record.next.effective_at,
            checked_at: confirmed_at(&e, &record.votes, &record.agreed).unwrap_or(0),
        }
    }

    /// The same for many tokens at once.
    pub fn share_infos(e: Env, tokens: Vec<Address>) -> Vec<ShareInfo> {
        let mut out = Vec::new(&e);
        for token in tokens {
            out.push_back(Self::share_info_of(e.clone(), token));
        }
        out
    }

    /// What was reported, by whom and when.
    pub fn record(e: Env, token: Address) -> Option<Record> {
        load(&e, &token)
    }

    pub fn reporters(e: Env) -> Vec<Address> {
        e.storage().instance().get(&Key::Reporters).unwrap()
    }

    pub fn threshold(e: Env) -> u32 {
        e.storage().instance().get(&Key::Threshold).unwrap()
    }
}

fn load(e: &Env, token: &Address) -> Option<Record> {
    e.storage().persistent().get(&Key::Record(token.clone()))
}

/// Two reports of the same change. Once it took effect, nobody can read the count from before it any
/// more, so that one stops mattering.
fn same(a: &Count, b: &Count, now: u64) -> bool {
    a.after == b.after
        && a.effective_at == b.effective_at
        && a.origin == b.origin
        && (a.before == b.before || a.effective_at <= now)
}

/// The last moment at which enough reporters were saying this. `None` if they never were.
fn confirmed_at(e: &Env, votes: &Vec<Vote>, count: &Count) -> Option<u64> {
    let threshold = ShareRegistry::threshold(e.clone());
    let now = e.ledger().timestamp();
    votes
        .iter()
        .rev()
        .filter(|vote| same(&vote.count, count, now))
        .nth(threshold as usize - 1)
        .map(|vote| vote.at)
}

/// An announced change takes effect by itself.
fn follow_the_clock(e: &Env, record: &mut Record) {
    if record.next.id != 0 && record.next.effective_at <= e.ledger().timestamp() {
        record.last = record.next.clone();
        record.next = NONE;
    }
}

/// Take in what enough reporters say. A change that was already announced keeps its number when its
/// date or its size is corrected.
fn agree(e: &Env, record: &mut Record, count: Count) {
    follow_the_clock(e, record);
    let first = record.last.shares == 0;
    if first {
        record.last.shares = count.before;
    }
    let ahead = count.effective_at > e.ledger().timestamp();
    if ahead && count.before != record.last.shares {
        panic_with_error!(e, RegistryError::MissedChange);
    }
    // The same count again means it never changed, or that an announced change was called off.
    let changed = count.after != record.last.shares || (first && count.effective_at > 0);
    let announced = core::mem::replace(&mut record.next, NONE).id;
    if ahead || changed {
        if announced == 0 {
            record.changes += 1;
        }
        let change = Change {
            id: record.changes,
            shares: count.after,
            effective_at: count.effective_at,
        };
        if ahead {
            record.next = change;
        } else {
            record.last = change;
        }
    }
    record.agreed = count;
}

#[cfg(test)]
mod test;
