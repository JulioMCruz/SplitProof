//! Separate testnet experiment. One C loan per desk, after B's full payoff.
use super::*;

const PRICE: i128 = 10 * UNIT;
const LOT: i128 = 20 * UNIT;
const LOAN: i128 = 85_500_000;
#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub committed: bool,
    pub due: u32,
    pub block: u32,
    pub done: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct ResultRow {
    pub code: u32,
    pub paid: i128,
    pub acquired: i128,
    pub surplus: i128,
    pub shares: i128,
    pub left: i128,
    pub block: u32,
}
fn terms(e: &Env) -> Terms {
    e.storage().instance().get(&2u32).unwrap()
}
fn save_terms(e: &Env, t: &Terms) {
    e.storage().instance().set(&2u32, t)
}
fn shock(e: &Env, d: &Desk) {
    let f = FeedClient::new(e, &d.feed);
    f.set_price(&Asset::Stellar(d.stock.clone()), &4_000_000);
    f.set_price(&Asset::Stellar(d.usd.clone()), &UNIT);
}
fn blank(code: u32, block: u32) -> ResultRow {
    ResultRow {
        code,
        block,
        paid: 0,
        acquired: 0,
        surplus: 0,
        shares: 0,
        left: 0,
    }
}
fn finish(
    e: &Env,
    d: &Desk,
    t: &mut Terms,
    paid: i128,
    acquired: i128,
    surplus: i128,
) -> ResultRow {
    let c = blend::Client::new(e, &d.pool);
    let borrower = if t.committed {
        e.current_contract_address()
    } else {
        d.people.second.clone()
    };
    let end = c.get_positions(&borrower);
    let shares = c.get_reserve(&d.usd).data.d_supply;
    assert!(end.liabilities.is_empty() && shares == 0 && cash(e, d) == 0);
    t.done = true;
    save_terms(e, t);
    let mut b = bid(e);
    b.spent = if t.committed && acquired > 0 {
        PRICE
    } else {
        0
    };
    b.open = 0;
    b.closed = true;
    save(e, &b);
    ResultRow {
        code: 0,
        paid,
        acquired,
        surplus,
        shares,
        left: end.collateral.get(0).unwrap_or(0),
        block: t.block,
    }
}
#[contractimpl]
impl DeskMarket {
    /// The maker chooses whether to keep the last ten in escrow. The maker can
    /// still cancel before C accepts. The first borrower must already be out.
    pub fn offer_c(e: Env, committed: bool) {
        let d = desk(&e);
        d.people.maker.require_auth();
        let b = bid(&e);
        assert!(b.open == 0 && !b.closed && b.used == 427_500_000 && b.locked == 50 * UNIT);
        assert!(!e.storage().instance().has(&3u32));
        e.storage().instance().set(&3u32, &committed);
    }
    /// C explicitly signs the mode, maturity and fixed 20-for-10 sale at entry.
    pub fn take_c(
        e: Env,
        committed: bool,
        due: u32,
        price: i128,
        book: depth::MarketBook,
    ) -> Terms {
        let d = desk(&e);
        let user = &d.people.second;
        user.require_auth();
        let mut b = bid(&e);
        let now = e.ledger().sequence();
        assert!(now < b.expires && due >= now + 6 && due <= now + 30 && price == PRICE);
        assert!(e.storage().instance().get::<_, bool>(&3u32) == Some(committed));
        assert!(!b.closed && b.open == 0 && !e.storage().instance().has(&2u32));
        verify_program(&e, &d.pricing);
        let q = depth::Client::new(&e, &d.pricing).quote_b(&book, &b.cut);
        assert!(
            q.group - b.used >= LOAN
                && c_room(&book) >= LOAN
                && b.budget - b.locked == PRICE
                && cash(&e, &d) == b.budget
        );
        let t = Terms {
            committed,
            due,
            block: 0,
            done: false,
        };
        save_terms(&e, &t);
        b.open = 1;
        b.used += LOAN;
        b.locked += PRICE;
        save(&e, &b);
        let me = e.current_contract_address();
        let refund = if committed { 50 * UNIT } else { 60 * UNIT };
        token::Client::new(&e, &d.usd).transfer(&me, &d.people.maker, &refund);
        mark(&e, &d);
        let c = blend::Client::new(&e, &d.pool);
        DollarClient::new(&e, &d.stock).mint(user, &LOT);
        let mut asks = request(&e, 2, &d.stock, LOT);
        asks.append(&request(&e, 4, &d.usd, LOAN));
        let owner = if committed { &me } else { user };
        c.set_status(&0);
        let state = c.submit(owner, user, user, &asks);
        c.set_status(&4);
        assert_eq!(
            state.liabilities.get(1),
            Some(c.get_reserve(&d.usd).data.d_supply)
        );
        assert_eq!(state.collateral.get(0), Some(LOT));
        t
    }
    /// C may pay early and keep the collateral. The bid then returns to its maker.
    pub fn cure(e: Env) -> ResultRow {
        let d = desk(&e);
        let user = &d.people.second;
        user.require_auth();
        let mut t = terms(&e);
        assert!(!t.done && e.ledger().sequence() < t.due);
        let c = blend::Client::new(&e, &d.pool);
        let me = e.current_contract_address();
        let owner = if t.committed { &me } else { user };
        let usd = token::Client::new(&e, &d.usd);
        let before = usd.balance(&d.pool);
        let mut asks = request(&e, 5, &d.usd, PRICE);
        asks.append(&request(&e, 3, &d.stock, LOT));
        c.set_status(&0);
        c.submit(owner, user, user, &asks);
        c.set_status(&4);
        if t.committed {
            usd.transfer(&me, &d.people.maker, &PRICE)
        }
        finish(&e, &d, &mut t, usd.balance(&d.pool) - before, 0, 0)
    }
    /// Any caller may trigger the preset test shock at maturity. No caller
    /// controls a destination, price, quantity, or which loan is settled.
    pub fn resolve(e: Env) -> ResultRow {
        let mut t = terms(&e);
        if t.done || t.block != 0 {
            return blank(2, t.block);
        }
        if e.ledger().sequence() < t.due {
            return blank(1, 0);
        }
        let d = desk(&e);
        shock(&e, &d);
        let c = blend::Client::new(&e, &d.pool);
        c.set_status(&0);
        if !t.committed {
            let auction = c.new_auction(
                &0,
                &d.people.second,
                &vec![&e, d.usd],
                &vec![&e, d.stock],
                &100,
            );
            c.set_status(&4);
            t.block = auction.block;
            save_terms(&e, &t);
            return blank(3, t.block);
        }
        let me = e.current_contract_address();
        let usd = token::Client::new(&e, &d.usd);
        assert_eq!(usd.balance(&me), PRICE);
        let before = usd.balance(&d.pool);
        let mut asks = request(&e, 5, &d.usd, PRICE);
        asks.append(&request(&e, 3, &d.stock, LOT));
        sign(&e, &d.usd, "transfer", (&me, &d.pool, PRICE).into_val(&e));
        c.submit(&me, &me, &me, &asks);
        c.set_status(&4);
        let paid = usd.balance(&d.pool) - before;
        assert!((LOAN..=PRICE).contains(&paid));
        token::Client::new(&e, &d.stock).transfer(&me, &d.people.maker, &LOT);
        if PRICE > paid {
            usd.transfer(&me, &d.people.second, &(PRICE - paid))
        }
        finish(&e, &d, &mut t, paid, LOT, PRICE - paid)
    }
    /// Direct Blend auction control. Keep the full principal with the buyer
    /// through tick 200. Do not compare to a fill that moves debt to the backstop.
    pub fn buy(e: Env) -> ResultRow {
        let mut t = terms(&e);
        let d = desk(&e);
        let maker = &d.people.maker;
        maker.require_auth();
        let now = e.ledger().sequence();
        assert!(!t.committed && !t.done && t.block > 0 && now > t.block && now <= t.block + 200);
        let c = blend::Client::new(&e, &d.pool);
        shock(&e, &d);
        let usd = token::Client::new(&e, &d.usd);
        let stock = token::Client::new(&e, &d.stock);
        let before = usd.balance(&d.pool);
        let held = stock.balance(maker);
        let mut asks = request(&e, 6, &d.people.second, 100);
        asks.append(&request(&e, 5, &d.usd, PRICE));
        asks.append(&request(&e, 3, &d.stock, LOT));
        c.set_status(&0);
        let state = c.submit(maker, maker, maker, &asks);
        c.set_status(&4);
        assert!(state.liabilities.is_empty() && state.collateral.is_empty());
        let sold = stock.balance(maker) - held;
        assert!(sold > 0 && sold <= LOT);
        finish(&e, &d, &mut t, usd.balance(&d.pool) - before, sold, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Ledger;
    fn loan(secured: bool) -> (Env, Address, Desk, u32) {
        let (e, id, d, book) = crate::tests::setup();
        let c = DeskMarketClient::new(&e, &id);
        c.fund(&1, &(60 * UNIT), &4500);
        c.draw(&1, &d.people.first, &427500000, &book);
        c.close(&1, &d.people.first, &false);
        c.offer_c(&secured);
        let due = e.ledger().sequence() + 12;
        assert!(c.try_take_c(&!secured, &due, &PRICE, &book).is_err());
        assert!(c.try_take_c(&secured, &due, &(PRICE - 1), &book).is_err());
        c.take_c(&secured, &due, &PRICE, &book);
        assert!(c.try_take_c(&secured, &due, &PRICE, &book).is_err());
        assert!(!c.release(&1).0);
        assert_eq!(c.resolve().code, 1);
        (e, id, d, due)
    }
    #[test]
    fn recovered_after_expiry_once() {
        let (e, id, d, due) = loan(true);
        let c = DeskMarketClient::new(&e, &id);
        e.ledger().set_sequence_number(due + 140);
        assert!(c.try_cure().is_err() && c.try_buy().is_err());
        let x = c.resolve();
        assert!(x.shares == 0 && x.acquired == LOT && x.paid + x.surplus == PRICE && x.left == 0);
        assert_eq!(
            token::Client::new(&e, &d.stock).balance(&d.people.maker),
            LOT
        );
        assert_eq!(c.resolve().code, 2);
    }
    #[test]
    fn cure_prevents_sale() {
        for secured in [true, false] {
            let (e, id, d, due) = loan(secured);
            let c = DeskMarketClient::new(&e, &id);
            assert_eq!(c.cure().shares, 0);
            e.ledger().set_sequence_number(due);
            assert_eq!(c.resolve().code, 2);
            assert_eq!(
                token::Client::new(&e, &d.stock).balance(&d.people.second),
                LOT
            );
            assert_eq!(
                token::Client::new(&e, &d.usd).balance(&d.people.maker),
                100 * UNIT
            );
        }
    }
    #[test]
    fn compare_blend_at_several_ticks() {
        extern crate std;
        let data = include_str!("../../../web/public/blend-curve.csv");
        for tick in [1, 140, 160, 171, 172, 180, 200] {
            let x = check_tick(tick);
            let line = std::format!("{tick},{},{},{}", x.acquired, x.paid, x.shares);
            assert_eq!(data.lines().nth(tick as usize).unwrap(), line);
        }
    }
    #[test]
    #[ignore = "regenerate the complete 200-tick local Blend reference"]
    fn auction_reference() {
        extern crate std;
        std::println!("BLEND,tick,acquired,paid,shares");
        for tick in 1..=200 {
            let x = check_tick(tick);
            std::println!("BLEND,{tick},{},{},{}", x.acquired, x.paid, x.shares);
        }
    }
    fn check_tick(tick: u32) -> ResultRow {
        let (e, id, _, due) = loan(false);
        let c = DeskMarketClient::new(&e, &id);
        e.ledger().set_sequence_number(due);
        let block = c.resolve().block;
        assert_eq!(block, due + 1);
        e.ledger().set_sequence_number(block + tick);
        e.ledger()
            .set_timestamp(e.ledger().timestamp() + 5 * u64::from(tick + 13));
        let x = c.buy();
        assert!(x.shares == 0 && x.acquired == LOT * i128::from(tick) / 200 && x.paid >= LOAN);
        assert!(c.try_buy().is_err());
        x
    }
}
