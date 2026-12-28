//! The vault's token: SEP-41 balances and allowances. Only a deposit creates tokens, and only a
//! withdrawal or their holder destroys them.

use crate::{extend_instance, Key, Vault, VaultArgs, VaultClient, VaultError};
use crate::{TTL_EXTEND_TO, TTL_THRESHOLD};
use soroban_sdk::{
    contractevent, contractimpl, contracttype, panic_with_error, token::TokenInterface, Address,
    Env, MuxedAddress, String,
};

#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    live_until_ledger: u32,
}

#[contractevent(topics = ["transfer"])]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub to_muxed_id: Option<u64>,
}

#[contractevent(topics = ["mint"], data_format = "single-value")]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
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

#[contractimpl]
impl TokenInterface for Vault {
    fn allowance(e: Env, from: Address, spender: Address) -> i128 {
        allowance(&e, &from, &spender).amount
    }

    fn approve(e: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        require_non_negative(&e, amount);
        extend_instance(&e);
        let current = e.ledger().sequence();
        if amount > 0 && live_until_ledger < current {
            panic_with_error!(&e, VaultError::InvalidExpiration);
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
        balance(&e, &id)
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

    /// Give tokens up for nothing. Their shares go to the other holders. `withdraw` is what you want.
    fn burn(e: Env, from: Address, amount: i128) {
        from.require_auth();
        destroy(&e, &from, amount);
    }

    /// The same, with an allowance.
    fn burn_from(e: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&e, &from, &spender, amount);
        destroy(&e, &from, amount);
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

pub fn supply(e: &Env) -> i128 {
    e.storage().instance().get(&Key::Supply).unwrap()
}

pub fn balance(e: &Env, id: &Address) -> i128 {
    let key = Key::Balance(id.clone());
    e.storage().persistent().get(&key).unwrap_or(0)
}

pub fn create(e: &Env, to: &Address, amount: i128) {
    receive(e, to, amount);
    add_supply(e, amount);
    Mint {
        to: to.clone(),
        amount,
    }
    .publish(e);
}

pub fn destroy(e: &Env, from: &Address, amount: i128) {
    spend(e, from, amount);
    add_supply(e, -amount);
    Burn {
        from: from.clone(),
        amount,
    }
    .publish(e);
}

fn add_supply(e: &Env, amount: i128) {
    let Some(supply) = supply(e).checked_add(amount) else {
        panic_with_error!(e, VaultError::Overflow);
    };
    e.storage().instance().set(&Key::Supply, &supply);
}

fn write(e: &Env, id: &Address, amount: i128) {
    let key = Key::Balance(id.clone());
    let store = e.storage().persistent();
    store.set(&key, &amount);
    store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn receive(e: &Env, id: &Address, amount: i128) {
    let Some(balance) = balance(e, id).checked_add(amount) else {
        panic_with_error!(e, VaultError::Overflow);
    };
    write(e, id, balance);
}

fn spend(e: &Env, id: &Address, amount: i128) {
    require_non_negative(e, amount);
    let balance = balance(e, id);
    if balance < amount {
        panic_with_error!(e, VaultError::InsufficientBalance);
    }
    write(e, id, balance - amount);
}

fn move_tokens(e: &Env, from: Address, to: Address, to_muxed_id: Option<u64>, amount: i128) {
    spend(e, &from, amount);
    receive(e, &to, amount);
    extend_instance(e);
    Transfer {
        from,
        to,
        amount,
        to_muxed_id,
    }
    .publish(e);
}

fn allowance(e: &Env, from: &Address, spender: &Address) -> Allowance {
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
    let allowance = allowance(e, from, spender);
    if allowance.amount < amount {
        panic_with_error!(e, VaultError::InsufficientAllowance);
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

fn require_non_negative(e: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(e, VaultError::NegativeAmount);
    }
}
