//! A fund that pays its dividends in new shares, a vault that holds some of them, and SplitProof as
//! the vault's oracle. The fund is a Stellar asset whose issuer approves every holder and can take
//! shares back, like BENJI.

use super::{expect, DAY, HOUR, ONE, T0, USD};
use demo_feed::{DemoFeed, DemoFeedClient};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, String, Symbol,
};
use splitproof_oracle::{Asset, Rules, Source, SplitProofOracle, SplitProofOracleClient, Status};
use vault::{Vault, VaultClient};

/// What BENJI paid per share on the night of December 27, 2026: 0.011329949%, with 18 decimals.
pub const NIGHT: i128 = 113_299_490_000_000;

pub struct Fund<'a> {
    pub e: Env,
    pub issuer: StellarAssetClient<'a>,
    pub shares: TokenClient<'a>,
    pub vault: VaultClient<'a>,
    pub feed: DemoFeedClient<'a>,
    pub oracle: SplitProofOracleClient<'a>,
    /// Whoever put the shares in the vault.
    pub ana: Address,
}

/// A fund moves little in a day, so more than 2% that a dividend does not explain is not served.
pub fn fund_rules() -> Rules {
    Rules {
        close_before: 6 * HOUR,
        max_move_bps: 200,
        max_price_age: 4 * DAY,
        max_mark_age: DAY,
        max_count_age: DAY,
        watch_for: 3 * DAY,
    }
}

/// Ana puts `shares` in the vault, on a day when one is worth `value`.
pub fn fund<'a>(shares: i128, value: i128) -> Fund<'a> {
    let e = Env::default();
    // Blend's constructor asks its admin to sign from inside the deployment.
    e.mock_all_auths_allowing_non_root_auth();
    e.ledger().set_timestamp(T0);
    let asset = e.register_stellar_asset_contract_v2(Address::generate(&e));
    for flag in [
        IssuerFlags::RequiredFlag,
        IssuerFlags::RevocableFlag,
        IssuerFlags::ClawbackEnabledFlag,
    ] {
        asset.issuer().set_flag(flag);
    }
    let asset = asset.address();
    let name = String::from_str(&e, "Vault Fund");
    let args = (&asset, Address::generate(&e), NIGHT, &name, &name);
    let vault = e.register(Vault, args);
    let feed = e.register(DemoFeed, (Address::generate(&e),));
    let oracle = e.register(SplitProofOracle, (Address::generate(&e), &feed));
    let f = Fund {
        issuer: StellarAssetClient::new(&e, &asset),
        shares: TokenClient::new(&e, &asset),
        vault: VaultClient::new(&e, &vault),
        feed: DemoFeedClient::new(&e, &feed),
        oracle: SplitProofOracleClient::new(&e, &oracle),
        ana: Address::generate(&e),
        e,
    };
    f.issuer.set_authorized(&vault, &true);
    f.give(&f.ana, shares);
    f.vault.deposit(&f.ana, &shares);
    f.publish(value);
    let share = Asset::Other(Symbol::new(&f.e, "FUND"));
    let expected = expect(ONE, value);
    f.oracle
        .list(&vault, &share, &Source::Vault, &fund_rules(), &expected);
    f
}

impl Fund<'_> {
    /// New shares for an approved holder.
    pub fn give(&self, to: &Address, shares: i128) {
        self.issuer.set_authorized(to, &true);
        self.issuer.mint(to, &shares);
    }

    /// The fund pays the vault, and somebody records it.
    pub fn pay(&self, shares: i128) {
        self.issuer.mint(&self.vault.address, &shares);
        self.vault.sync();
    }

    /// The fund publishes the value of one share.
    pub fn publish(&self, value: i128) {
        let share = demo_feed::Asset::Other(Symbol::new(&self.e, "FUND"));
        let shares = demo_feed::Asset::Stellar(self.shares.address.clone());
        self.feed.set_price(&share, &value);
        self.feed.set_price(&shares, &value);
    }

    pub fn status(&self) -> Status {
        self.oracle.status(&self.vault.address)
    }

    /// What a pool sees for one vault token.
    pub fn price(&self) -> Option<i128> {
        let asset = Asset::Stellar(self.vault.address.clone());
        self.oracle.lastprice(&asset).map(|p| p.price)
    }

    pub fn reopen(&self) -> i128 {
        self.oracle.reopen(&self.vault.address).price
    }

    pub fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }

    /// A dividend of `amount` dollars per share is announced two days ahead, and the value of a share
    /// will be `after`. The last value before it is marked. Returns the date.
    pub fn announce(&self, before: i128, after: i128, amount: i128) -> u64 {
        let date = self.announce_unmarked(before, after, amount);
        self.oracle.mark(&self.vault.address);
        date
    }

    /// The same, and nobody marks the last value.
    pub fn announce_unmarked(&self, before: i128, after: i128, amount: i128) -> u64 {
        let date = self.e.ledger().timestamp() + 2 * DAY;
        let ratio = (1_000_000 * (after + amount) / after) as u32;
        self.vault.announce(&ratio, &1_000_000, &date);
        self.at(date - 6 * HOUR - 1);
        self.publish(before);
        date
    }
}

/// Dollars with up to four decimals.
pub fn dollars(text: &str) -> i128 {
    let (whole, part) = text.split_once('.').unwrap_or((text, ""));
    let part: i128 = std::format!("{part:0<7}").parse().unwrap();
    whole.parse::<i128>().unwrap() * USD + part
}
