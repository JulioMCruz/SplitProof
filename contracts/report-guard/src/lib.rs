//! A reporter can retry an unchanged count. The registry and the guardian keep
//! their existing permissions. No source data or signing authority is stored.
#![no_std]
use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, symbol_short, Address, Env, Map, String,
    Symbol, TryFromVal, Val, Vec,
};

#[contracttype]
#[derive(Clone, PartialEq, Eq)]
pub struct Count {
    pub before: i128,
    pub after: i128,
    pub effective_at: u64,
    pub origin: String,
}
#[contracttype]
#[derive(Clone)]
pub struct Report {
    pub token: Address,
    pub count: Count,
}
#[contracttype]
#[derive(Clone)]
pub struct Retry {
    pub token: Address,
    pub checked: u64,
    pub multiplier: i128,
    pub effective: u64,
    pub origin: String,
}
#[contractclient(name = "RegistryClient")]
pub trait Registry {
    fn record(e: Env, token: Address) -> Option<Map<Symbol, Val>>;
    fn share_info_of(e: Env, token: Address) -> Map<Symbol, Val>;
    fn report(e: Env, reporter: Address, reports: Vec<Report>);
    fn threshold(e: Env) -> u32;
}

#[contract]
pub struct ReportGuard;

#[contractimpl]
impl ReportGuard {
    /// The reporter attests the time of the last source block. Only a recent
    /// observation made after the requested slot can refresh the exact same record.
    pub fn recover(
        e: Env,
        registry: Address,
        reporter: Address,
        slot: u64,
        observed: u64,
        retries: Vec<Retry>,
    ) -> u32 {
        reporter.require_auth();
        let now = e.ledger().timestamp();
        assert!(slot <= observed && observed <= now && now - observed <= 60 && now - slot <= 900);
        assert!(!retries.is_empty() && retries.len() <= 48);
        let client = RegistryClient::new(&e, &registry);
        // Do not overwrite pending dissent in a multi-reporter registry.
        assert!(client.threshold() == 1);
        let mut seen = Map::<Address, bool>::new(&e);
        let mut batch = Vec::new(&e);
        for retry in retries {
            let token = retry.token;
            assert!(!seen.contains_key(token.clone()));
            seen.set(token.clone(), true);
            let row = client.record(&token).unwrap();
            let agreed =
                Count::try_from_val(&e, &row.get(symbol_short!("agreed")).unwrap()).unwrap();
            let info = client.share_info_of(&token);
            let checked =
                u64::try_from_val(&e, &info.get(Symbol::new(&e, "checked_at")).unwrap()).unwrap();
            let pending =
                u32::try_from_val(&e, &info.get(Symbol::new(&e, "next_action_id")).unwrap())
                    .unwrap();
            assert!(checked == retry.checked && checked > 0 && checked < slot && pending == 0);
            assert!(agreed.effective_at == retry.effective && retry.effective <= observed);
            assert!(agreed.after == retry.multiplier && agreed.origin == retry.origin);
            batch.push_back(Report {
                token,
                count: agreed,
            });
        }
        client.report(&reporter, &batch);
        batch.len()
    }
}

#[cfg(test)]
mod test;
