//! A SEP-41 token for a tokenized stock or fund that can go through a stock split, a reverse split
//! or a reinvested dividend without touching anybody's balance.
//!
//! Balances, allowances and transfer amounts are raw token units and never change on their own. What
//! changes is the multiplier: how many shares one token stands for. The issuer announces a corporate
//! action ahead of time, and the new multiplier takes effect by itself at the announced second. No
//! transaction has to land at that moment.
//!
//! This follows the shape proposed in <https://github.com/orgs/stellar/discussions/2073>, and uses
//! the same 18-decimal multiplier as ERC-8056 so the numbers match across networks.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String, I256,
};

/// One share per token, with 18 decimals.
pub const ONE: i128 = 1_000_000_000_000_000_000;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TokenError {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    InvalidExpiration = 4,
    Overflow = 5,
    /// A ratio needs two different numbers above zero.
    InvalidRatio = 6,
    /// The action has to be announced at least `min_notice` seconds ahead.
    NoticeTooShort = 7,
    /// Another action is still waiting to take effect.
    ActionPending = 8,
    /// There is no action waiting to take effect.
    NothingPending = 9,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ActionKind {
    /// 4-for-1 is `num = 4, den = 1`. A 1-for-10 reverse split is `num = 1, den = 10`.
    Split = 0,
    /// A dividend reinvested in more shares: 0.8% more shares is `num = 1008, den = 1000`.
    Dividend = 1,
}

/// One corporate action, from its announcement on.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Action {
    pub id: u32,
    pub kind: ActionKind,
    pub num: u32,
    pub den: u32,
    /// Shares per token before the action, with 18 decimals.
    pub before: i128,
    /// Shares per token once it takes effect, with 18 decimals.
    pub after: i128,
    /// Unix time in seconds.
    pub effective_at: u64,
}

/// Everything an app needs to value the token, in one call. Plain numbers on purpose, so any issuer
/// can answer it: zeros mean "none".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShareInfo {
    /// Shares per token right now, with 18 decimals.
    pub multiplier: i128,
    /// The latest action that already took effect, and when.
    pub action_id: u32,
    pub effective_at: u64,
    /// The announced action that has not taken effect yet.
    pub next_action_id: u32,
    pub next_multiplier: i128,
    pub next_effective_at: u64,
    /// When these numbers were last confirmed. This token keeps its own, so always now.
    pub checked_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Name,
    Symbol,
    Supply,
    MinNotice,
    NextId,
    /// Latest action known to be in effect.
    Settled,
    /// Latest announced action. It may already be in effect.
    Announced,
    Balance(Address),
    Allowance(Address, Address),
}

#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    live_until_ledger: u32,
}

/// SEP-41 transfer event in the map format, with the multiplier as an extra key so an indexer can
/// show share amounts without another call.
#[contractevent(topics = ["transfer"])]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub to_muxed_id: Option<u64>,
    pub multiplier: i128,
}

#[contractevent(topics = ["mint"])]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub to_muxed_id: Option<u64>,
    pub multiplier: i128,
}

#[contractevent(topics = ["burn"], data_format = "single-value")]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contractevent(topics = ["approve"], data_format = "vec")]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contractevent(topics = ["action_announced"], data_format = "single-value")]
pub struct ActionAnnounced {
    #[topic]
    pub id: u32,
    pub action: Action,
}

#[contractevent(topics = ["action_cancelled"], data_format = "single-value")]
pub struct ActionCancelled {
    #[topic]
    pub id: u32,
    pub action: Action,
}

#[contract]
pub struct ShareToken;

#[contractimpl]
impl ShareToken {
    /// `min_notice` is how many seconds ahead the issuer has to announce an action.
    pub fn __constructor(e: Env, admin: Address, name: String, symbol: String, min_notice: u64) {
        let store = e.storage().instance();
        store.set(&Key::Admin, &admin);
        store.set(&Key::Name, &name);
        store.set(&Key::Symbol, &symbol);
        store.set(&Key::MinNotice, &min_notice);
        store.set(&Key::Supply, &0i128);
        store.set(&Key::NextId, &1u32);
    }

    /// Announce a split, a reverse split or a reinvested dividend. Issuer only.
    pub fn announce(e: Env, kind: ActionKind, num: u32, den: u32, effective_at: u64) -> Action {
        require_admin(&e);
        let store = e.storage().instance();
        let (last, next) = actions(&e);
        if next.is_some() {
            panic_with_error!(&e, TokenError::ActionPending);
        }
        let before = shares_per_token(&last);
        let min_notice: u64 = store.get(&Key::MinNotice).unwrap();
        if effective_at < e.ledger().timestamp().saturating_add(min_notice) {
            panic_with_error!(&e, TokenError::NoticeTooShort);
        }
        let after = apply(&e, before, num, den);
        let id: u32 = store.get(&Key::NextId).unwrap();
        let action = Action {
            id,
            kind,
            num,
            den,
            before,
            after,
            effective_at,
        };
        if let Some(last) = last {
            store.set(&Key::Settled, &last);
        }
        store.set(&Key::Announced, &action);
        store.set(&Key::NextId, &(id + 1));
        ActionAnnounced {
            id,
            action: action.clone(),
        }
        .publish(&e);
        action
    }

    /// Fix the ratio of the announced action and keep its date. Issuer only.
    ///
    /// Use this and not `cancel` when the split is really happening. Calling it off tells every app
    /// that the share count stays the same.
    pub fn correct(e: Env, num: u32, den: u32) -> Action {
        require_admin(&e);
        let (_, Some(mut action)) = actions(&e) else {
            panic_with_error!(&e, TokenError::NothingPending);
        };
        action.num = num;
        action.den = den;
        action.after = apply(&e, action.before, num, den);
        e.storage().instance().set(&Key::Announced, &action);
        ActionAnnounced {
            id: action.id,
            action: action.clone(),
        }
        .publish(&e);
        action
    }

    /// Call off an action before it takes effect. Issuer only.
    pub fn cancel(e: Env) {
        require_admin(&e);
        let (_, Some(action)) = actions(&e) else {
            panic_with_error!(&e, TokenError::NothingPending);
        };
        e.storage().instance().remove(&Key::Announced);
        ActionCancelled {
            id: action.id,
            action,
        }
        .publish(&e);
    }

    /// The multiplier, the last action and the next one, read at the same instant.
    pub fn share_info(e: Env) -> ShareInfo {
        let (last, next) = actions(&e);
        ShareInfo {
            multiplier: shares_per_token(&last),
            action_id: last.as_ref().map_or(0, |a| a.id),
            effective_at: last.as_ref().map_or(0, |a| a.effective_at),
            next_action_id: next.as_ref().map_or(0, |a| a.id),
            next_multiplier: next.as_ref().map_or(0, |a| a.after),
            next_effective_at: next.as_ref().map_or(0, |a| a.effective_at),
            checked_at: e.ledger().timestamp(),
        }
    }

    /// The latest action that took effect, in full.
    pub fn last_action(e: Env) -> Option<Action> {
        actions(&e).0
    }

    /// The announced action that has not taken effect yet, in full.
    pub fn next_action(e: Env) -> Option<Action> {
        actions(&e).1
    }

    /// How many shares one token stands for right now, with 18 decimals.
    pub fn multiplier(e: Env) -> i128 {
        multiplier(&e)
    }

    /// A holder's position in shares, with the token's decimals. For display only: transfers and
    /// allowances always use token units.
    pub fn shares_of(e: Env, id: Address) -> i128 {
        mul_div(&e, read_balance(&e, &id), multiplier(&e), ONE)
    }

    pub fn total_supply(e: Env) -> i128 {
        e.storage().instance().get(&Key::Supply).unwrap()
    }

    pub fn admin(e: Env) -> Address {
        e.storage().instance().get(&Key::Admin).unwrap()
    }

    /// Create new tokens. Issuer only.
    pub fn mint(e: Env, to: MuxedAddress, amount: i128) {
        require_admin(&e);
        require_non_negative(&e, amount);
        let address = to.address();
        add_supply(&e, amount);
        receive(&e, &address, amount);
        Mint {
            to: address,
            amount,
            to_muxed_id: to.id(),
            multiplier: multiplier(&e),
        }
        .publish(&e);
    }
}

#[contractimpl]
impl TokenInterface for ShareToken {
    fn allowance(e: Env, from: Address, spender: Address) -> i128 {
        read_allowance(&e, &from, &spender).amount
    }

    fn approve(e: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        require_non_negative(&e, amount);
        extend_instance(&e);
        let current = e.ledger().sequence();
        if amount > 0 && live_until_ledger < current {
            panic_with_error!(&e, TokenError::InvalidExpiration);
        }
        let key = Key::Allowance(from.clone(), spender.clone());
        let store = e.storage().temporary();
        store.set(
            &key,
            &Allowance {
                amount,
                live_until_ledger,
            },
        );
        if amount > 0 {
            let ttl = live_until_ledger - current;
            store.extend_ttl(&key, ttl, ttl);
        }
        Approve {
            from,
            spender,
            amount,
            live_until_ledger,
        }
        .publish(&e);
    }

    fn balance(e: Env, id: Address) -> i128 {
        read_balance(&e, &id)
    }

    fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        move_tokens(&e, from, to.address(), to.id(), amount);
    }

    fn transfer_from(e: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&e, &from, &spender, amount);
        move_tokens(&e, from, to, None, amount);
    }

    fn burn(e: Env, from: Address, amount: i128) {
        from.require_auth();
        burn_tokens(&e, from, amount);
    }

    fn burn_from(e: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&e, &from, &spender, amount);
        burn_tokens(&e, from, amount);
    }

    fn decimals(_e: Env) -> u32 {
        7
    }

    fn name(e: Env) -> String {
        e.storage().instance().get(&Key::Name).unwrap()
    }

    fn symbol(e: Env) -> String {
        e.storage().instance().get(&Key::Symbol).unwrap()
    }
}

/// The latest action in effect and the one still waiting, by the ledger's clock.
fn actions(e: &Env) -> (Option<Action>, Option<Action>) {
    let store = e.storage().instance();
    let announced: Option<Action> = store.get(&Key::Announced);
    match announced {
        Some(a) if a.effective_at <= e.ledger().timestamp() => (Some(a), None),
        next => (store.get(&Key::Settled), next),
    }
}

fn shares_per_token(last: &Option<Action>) -> i128 {
    last.as_ref().map_or(ONE, |a| a.after)
}

fn multiplier(e: &Env) -> i128 {
    shares_per_token(&actions(e).0)
}

/// Shares per token after an action.
fn apply(e: &Env, before: i128, num: u32, den: u32) -> i128 {
    if num == 0 || den == 0 || num == den {
        panic_with_error!(e, TokenError::InvalidRatio);
    }
    let after = mul_div(e, before, num as i128, den as i128);
    if after <= 0 {
        panic_with_error!(e, TokenError::InvalidRatio);
    }
    after
}

/// `a * b / d`, rounded down, without overflowing in the middle. All inputs are positive or zero.
fn mul_div(e: &Env, a: i128, b: i128, d: i128) -> i128 {
    if let Some(product) = a.checked_mul(b) {
        return product / d;
    }
    let wide = I256::from_i128(e, a)
        .mul(&I256::from_i128(e, b))
        .div(&I256::from_i128(e, d));
    match wide.to_i128() {
        Some(value) => value,
        None => panic_with_error!(e, TokenError::Overflow),
    }
}

fn require_admin(e: &Env) {
    let admin: Address = e.storage().instance().get(&Key::Admin).unwrap();
    admin.require_auth();
    extend_instance(e);
}

fn require_non_negative(e: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(e, TokenError::NegativeAmount);
    }
}

fn extend_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn read_balance(e: &Env, id: &Address) -> i128 {
    let key = Key::Balance(id.clone());
    e.storage().persistent().get(&key).unwrap_or(0)
}

fn write_balance(e: &Env, id: &Address, amount: i128) {
    let key = Key::Balance(id.clone());
    let store = e.storage().persistent();
    store.set(&key, &amount);
    store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn receive(e: &Env, id: &Address, amount: i128) {
    let Some(balance) = read_balance(e, id).checked_add(amount) else {
        panic_with_error!(e, TokenError::Overflow);
    };
    write_balance(e, id, balance);
}

fn spend(e: &Env, id: &Address, amount: i128) {
    let balance = read_balance(e, id);
    if balance < amount {
        panic_with_error!(e, TokenError::InsufficientBalance);
    }
    write_balance(e, id, balance - amount);
}

fn add_supply(e: &Env, amount: i128) {
    let store = e.storage().instance();
    let supply: i128 = store.get(&Key::Supply).unwrap();
    let Some(supply) = supply.checked_add(amount) else {
        panic_with_error!(e, TokenError::Overflow);
    };
    store.set(&Key::Supply, &supply);
}

fn move_tokens(e: &Env, from: Address, to: Address, to_muxed_id: Option<u64>, amount: i128) {
    require_non_negative(e, amount);
    extend_instance(e);
    spend(e, &from, amount);
    receive(e, &to, amount);
    Transfer {
        from,
        to,
        amount,
        to_muxed_id,
        multiplier: multiplier(e),
    }
    .publish(e);
}

fn burn_tokens(e: &Env, from: Address, amount: i128) {
    require_non_negative(e, amount);
    extend_instance(e);
    spend(e, &from, amount);
    add_supply(e, -amount);
    Burn { from, amount }.publish(e);
}

fn read_allowance(e: &Env, from: &Address, spender: &Address) -> Allowance {
    let key = Key::Allowance(from.clone(), spender.clone());
    match e.storage().temporary().get::<_, Allowance>(&key) {
        Some(a) if a.live_until_ledger >= e.ledger().sequence() => a,
        _ => Allowance {
            amount: 0,
            live_until_ledger: 0,
        },
    }
}

fn spend_allowance(e: &Env, from: &Address, spender: &Address, amount: i128) {
    require_non_negative(e, amount);
    let allowance = read_allowance(e, from, spender);
    if allowance.amount < amount {
        panic_with_error!(e, TokenError::InsufficientAllowance);
    }
    if amount > 0 {
        e.storage().temporary().set(
            &Key::Allowance(from.clone(), spender.clone()),
            &Allowance {
                amount: allowance.amount - amount,
                live_until_ledger: allowance.live_until_ledger,
            },
        );
    }
}

#[cfg(test)]
mod test;
