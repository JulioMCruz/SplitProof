//! The fund is a Stellar asset whose issuer approves every holder and can take shares back, like
//! BENJI. One night of BENJI is 0.011329949%, the rate of December 27, 2026.

extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger},
    token::StellarAssetClient,
    Error,
};
use std::vec::Vec;

const UNIT: i128 = 10_000_000;
const MILLION: i128 = 1_000_000 * UNIT;
const T0: u64 = 1_798_400_000;

struct World<'a> {
    e: Env,
    fund: TokenClient<'a>,
    issuer: StellarAssetClient<'a>,
    vault: VaultClient<'a>,
}

fn world<'a>() -> World<'a> {
    world_with(0)
}

/// A vault that knows from the start what a night brings.
fn world_with<'a>(night: i128) -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let asset = e.register_stellar_asset_contract_v2(Address::generate(&e));
    for flag in [
        IssuerFlags::RequiredFlag,
        IssuerFlags::RevocableFlag,
        IssuerFlags::ClawbackEnabledFlag,
    ] {
        asset.issuer().set_flag(flag);
    }
    let text = |s| String::from_str(&e, s);
    let announcer = Address::generate(&e);
    let args = (
        asset.address(),
        announcer,
        night,
        text("Vault Fund"),
        text("vFUND"),
    );
    let id = e.register(Vault, args);
    let w = World {
        fund: TokenClient::new(&e, &asset.address()),
        issuer: StellarAssetClient::new(&e, &asset.address()),
        vault: VaultClient::new(&e, &id),
        e,
    };
    w.issuer.set_authorized(&id, &true);
    w
}

fn night(shares: i128) -> i128 {
    shares * 11_329_949 / 100_000_000_000
}

fn code<T, E>(result: Result<Result<T, E>, Result<Error, soroban_sdk::InvokeError>>) -> u32 {
    match result {
        Err(Ok(error)) => error.get_code(),
        _ => 0,
    }
}

impl World<'_> {
    fn holder(&self, shares: i128) -> Address {
        let who = Address::generate(&self.e);
        self.issuer.set_authorized(&who, &true);
        self.issuer.mint(&who, &shares);
        who
    }

    /// Somebody new puts this many shares in.
    fn depositor(&self, shares: i128) -> Address {
        let who = self.holder(shares);
        self.vault.deposit(&who, &shares);
        who
    }

    /// The fund pays the vault.
    fn pay(&self, shares: i128) {
        self.issuer.mint(&self.vault.address, &shares);
    }

    /// One more night, as the fund pays it to every holder.
    fn pay_night(&self) {
        self.pay(night(self.vault.total_shares()));
        self.vault.sync();
    }

    fn leave(&self, who: &Address) -> i128 {
        self.vault.withdraw(who, &self.vault.balance(who));
        self.fund.balance(who)
    }

    fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }
}

#[test]
fn the_dividend_goes_to_whoever_put_the_shares_in() {
    let w = world();
    let ana = w.depositor(MILLION);
    w.pay(night(MILLION));
    let info = w.vault.sync();
    assert_eq!(info.multiplier, 1_000_113_299_490_000_000);
    assert_eq!((info.action_id, info.next_action_id), (0, 0));

    // 1,000,113.30 shares, without the 0.0001 that stays in the vault.
    let back = w.leave(&ana);
    assert_eq!(back, MILLION + night(MILLION) - KEPT - 1);
    assert_eq!(w.vault.total_supply(), KEPT);
}

#[test]
fn two_depositors_share_it_by_what_they_put_in() {
    let w = world();
    let (ana, ben) = (w.depositor(3 * MILLION), w.depositor(MILLION));
    w.at(T0 + DAY);
    w.pay(night(4 * MILLION));
    let (ana, ben) = (w.leave(&ana), w.leave(&ben));
    let close = |a: i128, b: i128| assert!((a - b).abs() <= 2 * KEPT, "{a} {b}");
    close(ana, 3 * MILLION + night(3 * MILLION));
    close(ben, MILLION + night(MILLION));
}

/// The fund missed some nights and pays them all at once. Ben comes in two minutes before.
#[test]
fn nights_paid_together_are_not_for_who_comes_in_late() {
    for nights in [2, 3, 5, 8] {
        for dust in [false, true] {
            let case = std::format!("{nights} {dust}");
            let w = world_with(113_299_490_000_000);
            let ana = w.depositor(MILLION);
            for day in 1..=10 {
                w.at(T0 + day * DAY);
                w.pay_night();
            }
            let owed = w.vault.shares_of(&ana);
            let paid_at = T0 + (10 + nights) * DAY;
            w.at(paid_at - 120);
            if dust {
                // A little from somebody else is not the payment of the fund.
                w.pay(1);
                w.vault.sync();
            }
            let ben = w.depositor(50 * MILLION);
            w.at(paid_at);
            w.pay(nights as i128 * night(owed));
            let got = w.leave(&ben) - 50 * MILLION;
            // Rounding, on 50 million shares.
            assert!(got < 10, "{case}: {got}");
            let due = owed + nights as i128 * night(owed);
            assert!(w.leave(&ana) >= due - KEPT - 20, "{case}");
        }
    }
}

/// Eve sends the smallest unit twice, a week apart, while the fund pays nothing. The vault does not
/// forget what a night brings, and she does not get the eight that are due.
#[test]
fn small_gifts_do_not_make_the_vault_forget_a_night() {
    let w = world_with(113_299_490_000_000);
    let ana = w.depositor(MILLION);
    for day in 1..=13 {
        w.at(T0 + day * DAY);
        w.pay_night();
    }
    let owed = w.vault.shares_of(&ana);
    for at in [T0 + 14 * DAY + 60, T0 + 21 * DAY + 120] {
        w.at(at);
        w.pay(1);
        w.vault.sync();
    }
    let eve = w.depositor(50 * MILLION);
    w.pay(8 * night(owed));
    // Rounding, on 50 million shares.
    assert!(w.leave(&eve) - 50 * MILLION < 10);
    assert!(w.leave(&ana) >= owed + 8 * night(owed) - KEPT - 20);
}

/// The fund pays as usual, a little more or less every night. Coming in costs one night, not two.
#[test]
fn nights_that_are_not_alike_cost_one_night() {
    let w = world_with(113_299_490_000_000);
    w.depositor(MILLION);
    for day in 1..=40 {
        w.at(T0 + day * DAY);
        let part = [100, 85, 97, 90][day as usize % 4];
        w.pay(night(w.vault.total_shares()) * part / 100);
        let multiplier = w.vault.sync().multiplier;
        w.at(T0 + day * DAY + DAY - 1);
        let cost = w.vault.entry_price() - multiplier;
        assert!(cost <= night(multiplier) + 1_000_000_000_000, "{day}");
    }
}

/// Nobody used the vault in its first month. The fund owes nothing for that time.
#[test]
fn an_empty_vault_waits_for_no_nights() {
    let w = world_with(113_299_490_000_000);
    w.at(T0 + 30 * DAY);
    w.depositor(MILLION);
    let ben = w.depositor(MILLION);
    assert!(w.leave(&ben) >= MILLION - night(MILLION) - 2);
}

/// The first deposit pays the last night for nobody: there was none.
#[test]
fn a_late_deposit_does_not_get_earlier_dividends() {
    let w = world();
    let ana = w.depositor(MILLION);
    for day in 1..=30 {
        w.at(T0 + day * DAY);
        w.pay_night();
    }
    let ben = w.depositor(MILLION);
    assert!(w.leave(&ben) <= MILLION);
    assert!(w.leave(&ana) >= MILLION + 30 * night(MILLION) - KEPT - 1);
}

/// The fund counts Ben's shares in his own account and pays him there. A minute later he puts them in
/// the vault, just before it is paid, and leaves right after. He would earn the same night twice.
#[test]
fn coming_in_right_before_the_payment_earns_nothing() {
    for nights in [0, 1, 2, 3, 10, 20] {
        for dust in [false, true] {
            let case = std::format!("{nights} {dust}");
            let w = world_with(113_299_490_000_000);
            let ana = w.depositor(MILLION);
            for day in 1..=nights {
                // The fund pays at 23:48 one night and at 23:47 the next.
                w.at(T0 + day * DAY - 60 * (day % 2));
                w.pay_night();
            }
            let owed = w.vault.shares_of(&ana);
            w.at(T0 + (nights + 1) * DAY - 120);
            if dust {
                // Tiny payments in between do not make it cheaper.
                w.pay(1);
                w.vault.sync();
            }
            let ben = w.depositor(50 * MILLION);
            w.at(T0 + (nights + 1) * DAY);
            // The vault is paid for what it held when the fund counted.
            w.pay(night(owed));
            assert!(w.leave(&ben) <= 50 * MILLION, "{case}");
            assert!(w.leave(&ana) >= owed + night(owed) - KEPT - 2, "{case}");
        }
    }
}

#[test]
fn whoever_stays_a_second_night_earns_it() {
    let w = world();
    w.depositor(MILLION);
    w.at(T0 + DAY);
    w.pay_night();
    let ben = w.depositor(MILLION);
    for day in 2..=3 {
        w.at(T0 + day * DAY);
        w.pay_night();
    }
    let earned = w.leave(&ben) - MILLION;
    assert!(earned >= night(MILLION) && earned < 2 * night(MILLION));
}

#[test]
fn leaving_early_leaves_the_dividend_behind() {
    let w = world();
    let (ana, ben) = (w.depositor(MILLION), w.depositor(MILLION));
    assert!(w.leave(&ben) <= MILLION);
    w.pay(night(MILLION));
    assert!(w.leave(&ana) >= MILLION + night(MILLION) - KEPT - 1);
}

#[test]
fn a_payment_sent_twice_or_by_mistake_belongs_to_the_holders() {
    let w = world();
    let ana = w.depositor(MILLION);
    w.pay(night(MILLION));
    w.vault.sync();
    w.pay(night(MILLION));
    w.vault.sync();
    // Nothing new arrived.
    let before = w.vault.share_info();
    assert_eq!(w.vault.sync().multiplier, before.multiplier);
    // Somebody sends 1,000 shares instead of depositing them.
    let ben = w.holder(1_000 * UNIT);
    w.fund.transfer(&ben, &w.vault.address, &(1_000 * UNIT));
    let total = MILLION + 2 * night(MILLION) + 1_000 * UNIT;
    assert_eq!(w.vault.total_shares(), total);
    // It does not make coming in cost more than 0.1%.
    let carla = w.depositor(MILLION);
    assert!(w.leave(&carla) >= MILLION * 999 / 1_000 - 1);
    assert!(w.leave(&ana) >= total - KEPT - 2);
}

/// The first depositor sends shares straight to the vault, so that a token costs more than what the
/// next one brings.
#[test]
fn nobody_can_inflate_a_token_to_rob_the_next_deposit() {
    let w = world();
    let eve = w.depositor(KEPT + 1);
    let gift = 1_000 * MILLION;
    w.pay(gift);
    // Ben gets something fair or nothing happens at all.
    let ben = w.holder(MILLION);
    match w.vault.try_deposit(&ben, &MILLION) {
        Ok(_) => assert!(w.leave(&ben) >= MILLION * 99 / 100),
        Err(_) => assert_eq!(w.fund.balance(&ben), MILLION),
    }
    // And Eve lost nearly everything she sent.
    assert!(w.leave(&eve) < gift / 500);
}

#[test]
fn too_little_is_refused() {
    let w = world();
    let ana = w.holder(MILLION);
    for shares in [-1, 0, 1, KEPT] {
        let refused = w.vault.try_deposit(&ana, &shares);
        assert_eq!(code(refused), VaultError::TooLittle as u32);
    }
    for tokens in [-1, 0] {
        let refused = w.vault.try_withdraw(&ana, &tokens);
        assert_eq!(code(refused), VaultError::TooLittle as u32);
    }
    let refused = w.vault.try_withdraw(&ana, &1);
    assert_ne!(code(refused), 0);
}

/// 5% announced for tomorrow. The shares arrive two days after that.
#[test]
fn an_announced_dividend_waits_for_its_shares() {
    let w = world();
    let (ana, ben) = (w.depositor(MILLION), w.depositor(MILLION));
    let before = w.vault.share_info().multiplier;
    let date = T0 + DAY;
    let next = w.vault.announce(&105, &100, &date);
    assert_eq!((next.before, next.after), (before, before * 105 / 100));

    w.at(date);
    let info = w.vault.sync();
    assert_eq!((info.action_id, info.next_action_id), (0, 1));
    assert_eq!(info.multiplier / 1_000_000_000, ONE / 1_000_000_000);
    let late = w.holder(MILLION);
    let refused = w.vault.try_deposit(&late, &MILLION);
    assert_eq!(code(refused), VaultError::DividendPending as u32);
    // A few shares are not the dividend.
    w.pay(MILLION / 100);
    assert_eq!(w.vault.sync().next_action_id, 1);
    // Leaving is always possible.
    assert_eq!(w.vault.withdraw(&ben, &UNIT), UNIT * 1_005 / 1_000);

    w.at(date + 2 * DAY);
    w.pay(9 * MILLION / 100);
    let info = w.vault.sync();
    assert_eq!((info.action_id, info.next_action_id), (1, 0));
    assert_eq!(info.effective_at, date);
    assert_eq!(info.multiplier / 1_000_000_000_000, 1_050_000);
    // Whoever comes in a week after the date does not get it, and does not pay a night of 5%.
    w.at(date + PATIENCE + 1);
    w.vault.deposit(&late, &MILLION);
    let back = w.leave(&late);
    assert!((MILLION * 999 / 1_000 - 1..=MILLION).contains(&back));
    assert!(w.leave(&ana) >= MILLION * 105 / 100 - KEPT);
}

/// The fund counts its holders, and Ben's shares are still in his own account. He puts 50 times as many
/// in the vault as there are, before the value falls, to take the dividend that is not for him.
#[test]
fn nobody_comes_in_for_an_announced_dividend() {
    let w = world();
    let ana = w.depositor(MILLION);
    let date = T0 + DAY;
    w.vault.announce(&105, &100, &date);
    let ben = w.holder(50 * MILLION);
    for at in [T0, date - 60, date, date + 3 * DAY] {
        w.at(at);
        let refused = w.vault.try_deposit(&ben, &(50 * MILLION));
        assert_eq!(code(refused), VaultError::DividendPending as u32);
    }
    w.pay(MILLION / 20);
    w.at(date + PATIENCE + 1);
    w.vault.deposit(&ben, &(50 * MILLION));
    assert!(w.leave(&ben) <= 50 * MILLION);
    assert!(w.leave(&ana) >= MILLION * 105 / 100 - 2 * KEPT);
}

/// Eve sends nine tenths of the announced shares herself, so the dividend seems to be here. She cannot
/// come in for the real one, which arrives four days after the date.
#[test]
fn a_gift_does_not_pass_for_the_dividend() {
    // The dividend is 5%. A gift is cheaper when less was announced.
    for announced in [50, 30] {
        let w = world();
        let ana = w.depositor(MILLION);
        let eve = w.holder(51 * MILLION);
        let date = T0 + DAY;
        w.vault.announce(&(1_000 + announced), &1_000, &date);
        w.at(date + 60);
        let gift = MILLION * announced as i128 * 901 / 1_000_000;
        w.fund.transfer(&eve, &w.vault.address, &gift);
        // An oracle can go on, and another dividend can be announced and called off.
        let info = w.vault.sync();
        assert_eq!((info.action_id, info.next_action_id), (1, 0));
        assert_eq!(w.vault.next_dividend(), None);
        w.vault.announce(&101, &100, &(date + 20 * DAY));
        w.vault.cancel();

        let come_in = || code(w.vault.try_deposit(&eve, &(50 * MILLION)));
        let closed = VaultError::DividendPending as u32;
        assert_eq!(come_in(), closed);
        w.at(date + 4 * DAY);
        w.pay(MILLION / 20);
        assert_eq!(come_in(), closed);
        // Leaving works all the time.
        assert!(w.vault.withdraw(&ana, &UNIT) > UNIT);
        w.at(date + PATIENCE);
        assert_eq!(come_in(), closed);
        w.at(date + PATIENCE + 1);
        assert_eq!(come_in(), 0);
        assert!(w.leave(&eve) <= 51 * MILLION - gift);
        assert!(w.leave(&ana) >= MILLION * 105 / 100 + gift - 2 * KEPT);
    }
}

/// After the date the value has fallen and people count on the announcement. Calling it off, or making
/// it so small that anything counts as its arrival, would let a friend of the announcer in.
#[test]
fn an_announcement_stands_once_its_date_has_passed() {
    let w = world();
    let ana = w.depositor(MILLION);
    let date = T0 + DAY;
    w.vault.announce(&105, &100, &date);
    w.at(date);
    let passed = VaultError::InvalidDate as u32;
    assert_eq!(code(w.vault.try_cancel()), passed);
    assert_eq!(code(w.vault.try_correct(&1_001, &1_000)), passed);
    let friend = w.holder(50 * MILLION);
    assert!(w.vault.try_deposit(&friend, &(50 * MILLION)).is_err());
    w.pay(MILLION / 20);
    assert_eq!(w.vault.sync().action_id, 1);
    assert!(w.leave(&ana) >= MILLION * 105 / 100 - 2 * KEPT);
}

#[test]
fn shares_that_arrive_early_count_as_the_announced_ones() {
    let w = world();
    w.depositor(MILLION);
    let date = T0 + DAY;
    w.vault.announce(&105, &100, &date);
    w.pay(5 * MILLION / 100);
    assert_eq!(w.vault.sync().next_action_id, 1);
    // A deposit would pay for the new shares, and then lose what they are worth on the date.
    let ben = w.holder(MILLION);
    let refused = w.vault.try_deposit(&ben, &MILLION);
    assert_eq!(code(refused), VaultError::DividendPending as u32);
    w.at(date);
    let info = w.vault.sync();
    assert_eq!((info.action_id, info.next_action_id), (1, 0));
}

#[test]
fn an_announcement_can_be_fixed_called_off_or_forgotten() {
    let w = world();
    w.depositor(MILLION);
    let announce = |num, den, at| code(w.vault.try_announce(&num, &den, &at));
    for (num, den) in [(100, 100), (99, 100), (200, 100), (1, 0), (0, 0)] {
        assert_eq!(
            announce(num, den, T0 + DAY),
            VaultError::InvalidRatio as u32
        );
    }
    for at in [T0, T0 + AHEAD + 1] {
        assert_eq!(announce(105, 100, at), VaultError::InvalidDate as u32);
    }
    assert_eq!(announce(105, 100, T0 + DAY), 0);
    assert_eq!(
        announce(105, 100, T0 + DAY),
        VaultError::DividendPending as u32
    );

    // It was 1%, and it arrived.
    w.vault.correct(&101, &100);
    w.at(T0 + DAY);
    assert_eq!(w.vault.sync().next_action_id, 1);
    w.pay(MILLION / 100);
    assert_eq!(w.vault.sync().action_id, 1);

    let now = T0 + DAY;
    assert_eq!(announce(105, 100, now + DAY), 0);
    w.vault.cancel();
    assert_eq!(w.vault.next_dividend(), None);
    let nothing = VaultError::NothingPending as u32;
    assert_eq!(code(w.vault.try_cancel()), nothing);
    assert_eq!(code(w.vault.try_correct(&105, &100)), nothing);

    // Nobody waits more than a week for one that never comes. Its number is not used again.
    assert_eq!(announce(105, 100, now + DAY), 0);
    w.at(now + DAY + PATIENCE);
    assert_eq!(w.vault.share_info().next_action_id, 3);
    w.at(now + DAY + PATIENCE + 1);
    assert_eq!(w.vault.share_info().next_action_id, 0);
    w.depositor(MILLION);
    assert_eq!(w.vault.announce(&105, &100, &(now + 30 * DAY)).id, 4);
}

#[test]
fn shares_the_issuer_takes_back_are_missing_at_once() {
    let w = world();
    let ana = w.depositor(MILLION);
    w.issuer.clawback(&w.vault.address, &(MILLION / 4));
    // Nobody called `sync`.
    assert_eq!(w.vault.share_info().multiplier, ONE * 3 / 4);
    assert!(w.leave(&ana) >= MILLION * 3 / 4 - KEPT);
}

/// The issuer took everything back. With next to nothing in the vault, rounding would take a third of
/// what somebody new brings.
#[test]
fn nobody_comes_in_after_everything_was_taken_back() {
    let w = world();
    let ana = w.depositor(MILLION);
    for left in [0, 10, MILLION / 1_001] {
        let held = w.vault.total_shares();
        w.issuer.clawback(&w.vault.address, &held);
        w.pay(left);
        let ben = w.holder(MILLION);
        let refused = w.vault.try_deposit(&ben, &MILLION);
        assert_eq!(code(refused), VaultError::TooLittle as u32, "{left}");
    }
    assert!(w.leave(&ana) >= MILLION / 1_001 - 1);
}

#[test]
fn the_vault_does_not_go_around_the_issuer() {
    let w = world();
    let ana = w.depositor(MILLION);
    // Anyone can hold vault tokens. Only an approved account can take shares out.
    let ben = Address::generate(&w.e);
    w.vault.transfer(&ana, &ben, &(MILLION / 2));
    assert!(w.vault.try_withdraw(&ben, &UNIT).is_err());
    w.issuer.set_authorized(&ben, &true);
    assert_eq!(w.vault.withdraw(&ben, &UNIT), UNIT);
    // And a vault that lost its approval keeps its shares where they are, and says so.
    w.issuer.set_authorized(&w.vault.address, &false);
    assert!(w.vault.try_withdraw(&ana, &UNIT).is_err());
    let frozen = VaultError::Frozen as u32;
    assert_eq!(code(w.vault.try_share_info()), frozen);
    w.issuer.set_authorized(&w.vault.address, &true);
    assert_eq!(code(w.vault.try_share_info()), 0);
}

#[test]
fn only_the_announcer_announces_and_nobody_moves_another_persons_shares() {
    let w = world();
    let ana = w.depositor(MILLION);
    w.vault.announce(&105, &100, &(T0 + DAY));
    let (signer, _) = w.e.auths()[0].clone();
    assert_eq!(signer, w.vault.announcer());
    w.vault.cancel();
    assert_eq!(w.e.auths()[0].0, w.vault.announcer());
    w.vault.withdraw(&ana, &UNIT);
    assert_eq!(w.e.auths()[0].0, ana);
    // `sync` needs nobody.
    w.vault.sync();
    assert!(w.e.auths().is_empty());

    w.e.set_auths(&[]);
    assert!(w.vault.try_withdraw(&ana, &UNIT).is_err());
    assert!(w.vault.try_transfer(&ana, &w.vault.address, &UNIT).is_err());
    assert!(w.vault.try_announce(&105, &100, &(T0 + DAY)).is_err());
}

#[test]
fn the_token_follows_sep_41() {
    let w = world();
    let (ana, ben) = (w.depositor(MILLION), Address::generate(&w.e));
    let supply = w.vault.total_supply();
    w.vault
        .approve(&ana, &ben, &(10 * UNIT), &(w.e.ledger().sequence() + 100));
    assert_eq!(w.vault.allowance(&ana, &ben), 10 * UNIT);
    w.vault.transfer_from(&ben, &ana, &ben, &(4 * UNIT));
    w.vault.burn_from(&ben, &ana, &UNIT);
    assert_eq!(w.vault.allowance(&ana, &ben), 5 * UNIT);
    let refused = w.vault.try_transfer_from(&ben, &ana, &ben, &(6 * UNIT));
    assert_eq!(code(refused), VaultError::InsufficientAllowance as u32);
    w.vault.burn(&ben, &(4 * UNIT));
    assert_eq!(w.vault.total_supply(), supply - 5 * UNIT);
    let refused = w.vault.try_transfer(&ben, &ana, &1);
    assert_eq!(code(refused), VaultError::InsufficientBalance as u32);
    let refused = w.vault.try_transfer(&ana, &ben, &-1);
    assert_eq!(code(refused), VaultError::NegativeAmount as u32);
    assert_eq!(w.vault.decimals(), 7);
}

/// 40 runs of 50 random moves. Whatever people do, a token never stands for less than before, the
/// tokens never stand for more shares than there are, and nobody takes out more than they put in and
/// what the fund paid.
#[test]
fn random_moves_never_take_from_the_others() {
    let mut seed: u64 = 20_261_228;
    let mut random = |below: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % below
    };
    for _ in 0..40 {
        let w = world();
        let people: Vec<Address> = (0..4).map(|_| w.holder(MILLION)).collect();
        let (mut paid, mut now) = (0, T0);
        let mut ratio = (0, 1);
        for _ in 0..50 {
            let who = &people[random(4) as usize];
            let size = 1 + random(1_000_000);
            let amount = 1 + random(MILLION as u64 / size) as i128;
            match random(5) {
                0 | 1 => {
                    let _ = w.vault.try_deposit(who, &amount.min(w.fund.balance(who)));
                }
                2 => {
                    let _ = w.vault.try_withdraw(who, &amount.min(w.vault.balance(who)));
                }
                3 => {
                    let more = random(1 + night(w.vault.total_shares()) as u64) as i128;
                    w.pay(more);
                    paid += more;
                    w.vault.sync();
                }
                _ => {
                    now += random(2 * DAY);
                    w.at(now);
                }
            }
            let (held, supply) = (w.vault.total_shares(), w.vault.total_supply());
            if supply > 0 {
                assert!(held * ratio.1 >= ratio.0 * supply, "a token lost value");
                ratio = (held, supply);
            }
            let owed: i128 = people.iter().map(|who| w.vault.shares_of(who)).sum();
            assert!(owed <= held);
            let info = w.vault.share_info();
            assert!(info.multiplier * supply <= held * ONE);
        }
        let out: i128 = people.iter().map(|who| w.fund.balance(who)).sum();
        assert_eq!(out + w.vault.total_shares(), 4 * MILLION + paid);
    }
}
