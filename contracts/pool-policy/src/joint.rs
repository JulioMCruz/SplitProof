//! Two named testnet borrowers, two independent positions, one shared exit.
//! There is no draw or separate quote-approval entry point in this binary.
use super::*;

const RATE: i128 = 1_000_000_000_000;
#[contracttype]
#[derive(Clone)]
pub struct Pair {
    pub single: Quote,
    pub first_at: i128,
    pub both_at: i128,
    pub qty: i128,
    pub out: i128,
}
#[contracttype]
#[derive(Clone)]
pub struct JointReceipt {
    pub draw: Receipt,
    pub requested: i128,
    pub individual: i128,
    pub available: i128,
    pub shares: i128,
    pub user_shares: i128,
    pub rate: i128,
    pub digest: BytesN<32>,
}

fn exact(p: &Pair, now: i128) -> bool {
    let q = &p.single;
    q.qty <= DEPOSIT
        && p.qty == q.qty * 2
        && p.out > 0
        && p.first_at >= q.at
        && p.first_at <= now
        && p.both_at >= q.at
        && p.both_at <= now
        && (p.both_at - p.first_at).abs() <= 3
}
fn shared(out: i128) -> i128 {
    (out * 9500 / 10000 * 9 / 10).min(70 * UNIT)
}
// Reserve accounting mints debt shares rounded up. Floor once into shares,
// then back to transferable tUSD, so even one extra token unit cannot fit.
fn room(cap: i128, shares: i128, rate: i128) -> i128 {
    assert!(rate >= RATE && shares >= 0);
    (cap * RATE / rate - shares).max(0) * rate / RATE
}
fn signed_pair(e: &Env, p: &Pair, votes: &Vec<Vote>, parts: &Parts) -> bool {
    if votes.len() != 3 {
        return false;
    }
    let q = &p.single;
    let raw = message(e, q);
    let mut joint = Bytes::from_slice(e, b"splitproof.cc/testnet/SPY-USDC/joint/v1\n");
    joint.append(&raw);
    for n in [p.first_at, p.both_at, p.qty, p.out] {
        joint.extend_from_slice(&n.to_be_bytes());
    }
    joint.append(&e.current_contract_address().to_xdr(e));
    let mut seen = 0u32;
    for v in votes.iter() {
        let (key, msg) = match v.slot {
            0 => (BytesN::from_array(e, &KEY), &raw),
            1 => (parts.east.clone(), &joint),
            2 => (parts.west.clone(), &joint),
            _ => return false,
        };
        e.crypto().ed25519_verify(&key, msg, &v.sig);
        seen |= 1 << v.slot;
    }
    seen == 7
}

#[contractimpl]
impl PoolPolicy {
    pub fn invite(e: Env, visitor: Address, peer: Address) {
        authorize(&e, &visitor);
        assert_ne!(visitor, peer);
        assert!(!e.storage().instance().has(&3u32));
        e.storage().instance().set(&3u32, &peer);
    }
    pub fn join(e: Env, visitor: Address) {
        visitor.require_auth();
        assert_eq!(
            e.storage().instance().get::<_, Address>(&3u32).unwrap(),
            visitor
        );
        assert!(!e.storage().instance().has(&4u32));
        let s: Scene = e.storage().instance().get(&1u32).unwrap();
        let c = blend::Client::new(&e, &s.pool);
        assert_eq!(c.get_config().status, LOCKED);
        DollarClient::new(&e, &s.stock).mint(&visitor, &DEPOSIT);
        c.set_status(&0);
        c.submit(
            &visitor,
            &visitor,
            &visitor,
            &request(&e, 2, &s.stock, DEPOSIT),
        );
        c.set_status(&LOCKED);
        assert_eq!(c.get_config().status, LOCKED);
        e.storage().instance().set(&4u32, &true);
    }
    pub fn joint_draw(
        e: Env,
        visitor: Address,
        amount: i128,
        fit: bool,
        p: Pair,
        votes: Vec<Vote>,
    ) -> JointReceipt {
        visitor.require_auth();
        let store = e.storage().instance();
        let parts: Parts = store.get(&0u32).unwrap();
        let peer: Address = store.get(&3u32).unwrap();
        assert!(store.has(&4u32) && amount > 0 && (visitor == parts.owner || visitor == peer));
        let s: Scene = store.get(&1u32).unwrap();
        let c = blend::Client::new(&e, &s.pool);
        assert_eq!(c.get_config().status, LOCKED);
        let q = &p.single;
        let now = i128::from(e.ledger().timestamp());
        let verified = signed_pair(&e, &p, &votes, &parts);
        let individual = stressed(q, 500);
        let limit = shared(p.out);
        let reserve = c.get_reserve(&s.usd).data;
        let shares = reserve.d_supply;
        let rate = reserve.d_rate;
        let before = (shares * rate + RATE - 1) / RATE;
        let a = c.get_positions(&parts.owner);
        let b = c.get_positions(&peer);
        let x = a.liabilities.get(1).unwrap_or(0);
        let y = b.liabilities.get(1).unwrap_or(0);
        let user_shares = if visitor == peer { y } else { x };
        let available = room(limit, shares, rate).min(room(individual, user_shares, rate));
        let requested = amount;
        let amount = if fit { amount.min(available) } else { amount };
        let stock_rate = c.get_reserve(&s.stock).data.b_rate;
        let last: Option<(i128, BytesN<32>)> = store.get(&5u32);
        let result = if !verified {
            "NoQuorum"
        } else if !valid(q, now) {
            "Expired"
        } else if !exact(&p, now)
            || q.count != s.quote.count
            || q.at < s.quote.at
            || a.collateral.get(0).unwrap_or(0) * stock_rate / RATE < q.qty
            || b.collateral.get(0).unwrap_or(0) * stock_rate / RATE < q.qty
            || shares != x + y
        {
            "Hold"
        } else if last.is_some_and(|(at, d)| q.at < at || (q.at == at && q.digest != d)) {
            "Replay"
        } else if x * rate > individual * RATE
            || y * rate > individual * RATE
            || amount > room(individual, user_shares, rate)
        {
            "Individual"
        } else if !permits(limit, before, amount) || amount > available {
            "SharedLimit"
        } else {
            let feed = FeedClient::new(&e, &s.feed);
            feed.set_price(&Asset::Other(Symbol::new(&e, "SPY")), &q.share);
            feed.set_price(&Asset::Stellar(s.usd.clone()), &UNIT);
            c.set_status(&0);
            c.submit(
                &visitor,
                &visitor,
                &visitor,
                &request(&e, 4, &s.usd, amount),
            );
            c.set_status(&LOCKED);
            let debt = c.get_positions(&visitor).liabilities.get(1).unwrap();
            let actual = c.get_reserve(&s.usd).data;
            assert!(
                debt * actual.d_rate <= individual * RATE
                    && actual.d_supply * actual.d_rate <= limit * RATE
            );
            store.set(&5u32, &(q.at, q.digest.clone()));
            "Lent"
        };
        let status = c.get_config().status;
        let after = total(&c, &s.usd);
        assert_eq!(status, LOCKED);
        JointReceipt {
            draw: Receipt {
                result: Symbol::new(&e, result),
                before,
                after,
                limit,
                amount,
                user: visitor,
                status,
                at: q.at,
            },
            requested,
            individual,
            available,
            shares,
            user_shares,
            rate,
            digest: q.digest.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signed_example_boundary() {
        let cap = shared(50_711_850);
        assert_eq!(cap, 43_358_631);
        assert!(permits(41_165_883, 0, 40_000_000));
        assert!(!permits(cap, 40_000_000, 40_000_000));
        let left = room(cap, 40_000_000, RATE);
        assert_eq!(left, 3_358_631);
        assert!(permits(cap, 40_000_000, left));
        assert!(!permits(cap, 40_000_000, left + 1));
    }
    #[test]
    fn maximum_includes_debt_rounding() {
        for rate in [RATE, RATE + 1, RATE + 90000, RATE * 2 + 3] {
            for shares in [0, 1, 5000, 1_000_000] {
                let cap = 41_505_569;
                let max = room(cap, shares, rate);
                let fits = |n: i128| (shares + (n * RATE + rate - 1) / rate) * rate <= cap * RATE;
                assert!(fits(max));
                assert!(!fits(max + 1));
            }
        }
        assert_eq!(room(1, 2, RATE), 0);
        assert_eq!(shared(100 * UNIT), 70 * UNIT);
    }
}
