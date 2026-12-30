//! A loan against the real SNDK token, on a local copy of a few entries of Stellar's main network.
//! Its issuer asks for no approval, so a Blend pool can hold it as it is.
//!
//! These tests never use the network: `tests/data/mainnet.json` and `tests/data/mainnet-stock.json`
//! hold the entries, and `web/src/snapshot.ts` reads them again for whoever wants to check.
//!
//! **Real, as on the main network:** the account that issues the 47 stock tokens, with its switches.
//! SNDK's own contract. Circle's USDC, its contract and its issuer. The code of Blend's v2.1 pools. The 8
//! shares in a token, and the second they took effect. What a share cost before and after the split.
//!
//! **Made up here:** Ana and the lender, and the SNDK and USDC they start with. Pools that run Blend's
//! code with settings of ours, and a stand-in for its insurance fund. The price feed and the reporter
//! of the registry, who repeat the real numbers. The day of the split is played on the copy of today.
//! SplitProof and the registry run from this folder. **Signatures are made up too, and the tests check
//! whose they are.**

extern crate std;

mod common;

use common::*;
use demo_backstop::DemoBackstop;
use demo_feed::{DemoFeed, DemoFeedClient};
use demo_multiply::DemoMultiply;
use share_registry::{Count, Report, ShareRegistry, ShareRegistryClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        AccountId, AlphaNum4, AssetCode4, LedgerEntryData, LedgerKey, LedgerKeyAccount, Limits,
        PublicKey, ScAddress, ScErrorType, Uint256, WriteXdr,
    },
    Address, Bytes, BytesN, ContractExecutable, Env, Executable, String, Symbol, TryIntoVal,
};
use splitproof_oracle::{Asset, Source, SplitProofOracle, SplitProofOracleClient};
use std::{boxed::Box, format};

#[allow(clippy::too_many_arguments)]
mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}
use blend::{Client as Pool, Request, ReserveConfig};

const COPY: &str = "tests/data/mainnet.json";
const STOCK_COPY: &str = "tests/data/mainnet-stock.json";
const ISSUER: &str = "GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA";
const SNDK: &str = "CDXNTHFMGQM33UGQBSLZI3BV5UWW62QGZLCEKOXJKMFN2W3KQZKE3LTQ";
const USDC: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
/// Franklin Templeton's fund. Its issuer approves every holder.
const BENJI: &str = "CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A";
/// "Fixed v2.1", a Blend pool that is open on the main network.
const REAL_POOL: &str = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";

const SUPPLY: u32 = 0;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
/// What Blend answers when a loan would not have enough collateral.
const NOT_ENOUGH_COLLATERAL: Option<u32> = Some(1205);
/// Blend stops without a code of its own when its oracle gives no price.
const NO_PRICE: Option<u32> = None;
/// Blend keeps its interest rates with 12 decimals.
const RATE: i128 = 1_000_000_000_000;

/// November 20, 2026, 14:30 UTC, when a token became 8 shares.
const SPLIT: u64 = 1_795_185_000;
/// What a share cost at the close before the split, at the open after it, and on December 28, 2026.
const BEFORE: i128 = 75_516 * USD / 100;
const AFTER: i128 = 8_991 * USD / 100;
const TODAY: i128 = 8_652 * USD / 100;
/// December 28, 2026, 20:00 UTC.
const TODAY_AT: u64 = 1_798_488_000;
const TOKENS: i128 = 10 * UNIT;

struct Market<'a> {
    e: Env,
    sndk: StellarAssetClient<'a>,
    usdc: StellarAssetClient<'a>,
    feed: DemoFeedClient<'a>,
    registry: ShareRegistryClient<'a>,
    oracle: SplitProofOracleClient<'a>,
    ana: Address,
}

/// The local copy, and Ana's account in it, which does not exist on the main network.
fn copy() -> (Env, Address) {
    let mut copy = Env::from_ledger_snapshot_file(COPY).to_ledger_snapshot();
    let stock = Env::from_ledger_snapshot_file(STOCK_COPY).to_ledger_snapshot();
    copy.ledger_entries.extend(stock.ledger_entries.clone());

    // An account like the issuer's, with another name.
    let account_id = AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([1; 32])));
    let (_, (mut entry, _)) = stock.ledger_entries[0].clone();
    let LedgerEntryData::Account(account) = &mut entry.data else {
        panic!("The issuer is an ordinary account.");
    };
    account.account_id = account_id.clone();
    account.balance = 100 * UNIT as i64;
    let key = LedgerKey::Account(LedgerKeyAccount {
        account_id: account_id.clone(),
    });
    copy.ledger_entries.push((Box::new(key), (entry, None)));

    let e = Env::from_ledger_snapshot(copy);
    let ana = ScAddress::Account(account_id).try_into_val(&e).unwrap();
    (e, ana)
}

/// Ana holds 20 SNDK, and a token stands for the shares that `count` says. SplitProof is told both the
/// count and the price of a share, and has the token listed.
fn market<'a>(now: u64, count: (i128, i128, u64), share_price: i128) -> Market<'a> {
    let (e, ana) = copy();
    // From here on nobody has to sign anything, and `submit` looks at who would have. Blend's
    // constructor asks its admin to sign from inside the deployment.
    e.mock_all_auths_allowing_non_root_auth();
    e.ledger().set_timestamp(now);
    let feed = e.register(DemoFeed, (Address::generate(&e),));
    let reporters = vec![&e, Address::generate(&e)];
    let registry = e.register(ShareRegistry, (reporters, 1u32));
    let oracle = e.register(SplitProofOracle, (Address::generate(&e), &feed));
    let m = Market {
        sndk: StellarAssetClient::new(&e, &Address::from_str(&e, SNDK)),
        usdc: StellarAssetClient::new(&e, &Address::from_str(&e, USDC)),
        feed: DemoFeedClient::new(&e, &feed),
        registry: ShareRegistryClient::new(&e, &registry),
        oracle: SplitProofOracleClient::new(&e, &oracle),
        ana,
        e,
    };
    m.sndk.trust(&m.ana);
    m.usdc.trust(&m.ana);
    m.sndk.mint(&m.ana, &(2 * TOKENS));

    m.publish(share_price);
    m.report(count);
    let shares = m.registry.share_info_of(&m.sndk.address).multiplier;
    m.oracle.list(
        &m.sndk.address,
        &Asset::Other(Symbol::new(&m.e, "SNDK")),
        &Source::Registry(registry),
        &rules(),
        &expect(shares, share_price * shares / ONE),
    );
    m
}

impl<'a> Market<'a> {
    /// The price of a share and of a dollar. Whoever asks this feed for a token gets the price of one
    /// share.
    fn publish(&self, share_price: i128) {
        let share = demo_feed::Asset::Other(Symbol::new(&self.e, "SNDK"));
        let token = demo_feed::Asset::Stellar(self.sndk.address.clone());
        let dollar = demo_feed::Asset::Stellar(self.usdc.address.clone());
        self.feed.set_price(&share, &share_price);
        self.feed.set_price(&token, &share_price);
        self.feed.set_price(&dollar, &USD);
    }

    /// The shares in a token before a change, after it, and when it takes effect.
    fn report(&self, (before, after, effective_at): (i128, i128, u64)) {
        let origin = "eip155:4663/erc20:0xB90A19fF0Af67f7779afF50A882A9CfF42446400";
        let count = Count {
            before,
            after,
            effective_at,
            origin: String::from_str(&self.e, origin),
        };
        let token = self.sndk.address.clone();
        let reporter = self.registry.reporters().get_unchecked(0);
        let reports = vec![&self.e, Report { token, count }];
        self.registry.report(&reporter, &reports);
    }

    /// A new pool out of the code on the main network, with $50,000 to lend. Ana puts 10 SNDK in it.
    /// It lends up to 70% of their value, and keeps 5% of that aside.
    fn pool(&self, oracle: &Address) -> Pool<'a> {
        let e = &self.e;
        let Some(Executable::Wasm(code)) = Address::from_str(e, REAL_POOL).executable() else {
            panic!("The real pool is not in the copy.");
        };
        let args = (
            Address::generate(e),
            String::from_str(e, "SNDK"),
            oracle,
            1_000_000u32,
            4u32,
            0i128,
            e.register(DemoBackstop, ()),
            Address::generate(e),
        );
        let pool = e
            .deployer()
            .with_address(Address::generate(e), BytesN::from_array(e, &[0; 32]))
            .deploy_contract(ContractExecutable::Wasm(code), args);
        let pool = Pool::new(e, &pool);
        let (sndk, usdc) = (&self.sndk.address, &self.usdc.address);
        for (index, asset, c_factor, l_factor) in [(0, sndk, 7_000_000, 0), (1, usdc, 0, 9_500_000)]
        {
            let config = ReserveConfig {
                index,
                decimals: 7,
                c_factor,
                l_factor,
                util: 5_000_000,
                max_util: 9_500_000,
                r_base: 1_000,
                r_one: 500_000,
                r_two: 1_000_000,
                r_three: 5_000_000,
                reactivity: 0,
                supply_cap: i64::MAX as i128,
                enabled: true,
            };
            pool.queue_set_reserve(asset, &config);
            pool.set_reserve(asset);
        }
        pool.set_status(&0);

        let lender = Address::generate(e);
        self.usdc.mint(&lender, &(50_000 * USD));
        self.submit(&pool, &lender, SUPPLY, usdc, 50_000 * USD)
            .unwrap();
        self.submit(&pool, &self.ana, SUPPLY_COLLATERAL, sndk, TOKENS)
            .unwrap();
        pool
    }

    /// Whoever asks is the only one who signs. When Blend says no, this gives its code.
    fn submit(
        &self,
        pool: &Pool,
        who: &Address,
        request_type: u32,
        asset: &Address,
        amount: i128,
    ) -> Result<(), Option<u32>> {
        let request = Request {
            request_type,
            address: asset.clone(),
            amount,
        };
        match pool.try_submit(who, who, who, &vec![&self.e, request]) {
            Ok(_) => {
                let signed = self.e.auths();
                assert!(signed.len() == 1 && signed[0].0 == *who, "{signed:?}");
                Ok(())
            }
            Err(error) => Err(error
                .ok()
                .filter(|error| error.is_type(ScErrorType::Contract))
                .map(|error| error.get_code())),
        }
    }

    fn borrow(&self, pool: &Pool, amount: i128) -> Result<(), Option<u32>> {
        self.submit(pool, &self.ana, BORROW, &self.usdc.address, amount)
    }

    fn balance(&self, asset: &StellarAssetClient, who: &Address) -> i128 {
        TokenClient::new(&self.e, &asset.address).balance(who)
    }

    /// The dollars that are gone if Ana does not pay back: what she owes, less what her shares are
    /// worth after the split.
    fn short(&self, pool: &Pool) -> i128 {
        self.short_at(pool, 8 * AFTER)
    }

    fn short_at(&self, pool: &Pool, token_price: i128) -> i128 {
        let owed = pool.get_positions(&self.ana).liabilities.get(1).unwrap();
        let rate = pool.get_reserve(&self.usdc.address).data.d_rate;
        let worth = self.balance(&self.sndk, &pool.address) * token_price / UNIT;
        (owed * rate / RATE - worth).max(0)
    }
}

/// `mainnet.rs` checks the same of USDC and of Blend's code.
#[test]
fn the_copy_has_the_real_sndk_and_it_asks_for_no_approval() {
    let (e, _) = copy();
    let entries = Env::from_ledger_snapshot_file(STOCK_COPY)
        .to_ledger_snapshot()
        .ledger_entries;
    let LedgerEntryData::Account(issuer) = &entries[0].1 .0.data else {
        panic!("The issuer is an ordinary account.");
    };
    let id = ScAddress::Account(issuer.account_id.clone());
    let address: Address = id.try_into_val(&e).unwrap();
    assert_eq!(address, Address::from_str(&e, ISSUER));
    // No approval needed, none that can be taken away, and no taking back.
    assert_eq!(issuer.flags, 0);

    // The address of SNDK's contract follows from the asset.
    let asset = soroban_sdk::xdr::Asset::CreditAlphanum4(AlphaNum4 {
        asset_code: AssetCode4(*b"SNDK"),
        issuer: issuer.account_id.clone(),
    });
    let asset = Bytes::from_slice(&e, &asset.to_xdr(Limits::none()).unwrap());
    let sndk = Address::from_str(&e, SNDK);
    let derived = e.deployer().with_stellar_asset(asset).deployed_address();
    assert_eq!(derived, sndk);
    assert_eq!(sndk.executable(), Some(Executable::StellarAsset));

    // Can a contract that nobody has heard of hold it? BENJI is there to compare.
    let contract = Address::generate(&e);
    let approved = |asset| StellarAssetClient::new(&e, asset).authorized(&contract);
    assert!(approved(&sndk));
    assert!(!approved(&Address::from_str(&e, BENJI)));
}

/// Today's 8 shares and today's price. The other pool reads a feed that counts a token as one share.
#[test]
fn a_loan_against_real_sndk_needs_nobodys_approval() {
    let m = market(TODAY_AT, (ONE, 8 * ONE, SPLIT), TODAY);
    let sndk = Asset::Stellar(m.sndk.address.clone());
    let value = m.oracle.lastprice(&sndk).unwrap().price;
    assert_eq!(value, 69_216 * USD / 100);

    let (with, alone) = (m.pool(&m.oracle.address), m.pool(&m.feed.address));
    assert_eq!(m.balance(&m.sndk, &m.ana), 0);
    // The most that each of them lends against the same 10 tokens, in whole dollars.
    for (pool, most) in [(&with, 4_602 * USD), (&alone, 575 * USD)] {
        assert_eq!(m.balance(&m.sndk, &pool.address), TOKENS);
        assert_eq!(m.borrow(pool, most), Ok(()));
        assert_eq!(m.borrow(pool, USD), Err(NOT_ENOUGH_COLLATERAL));
    }
    assert_eq!(m.balance(&m.usdc, &m.ana), 5_177 * USD);

    // A month later she pays both back, with $100 of her own for the interest, and leaves. Nobody told
    // the feed or the registry anything since: paying back needs no price.
    m.e.ledger().set_timestamp(TODAY_AT + 30 * DAY);
    m.usdc.mint(&m.ana, &(100 * USD));
    for pool in [&with, &alone] {
        let all = m.balance(&m.usdc, &m.ana);
        m.submit(pool, &m.ana, REPAY, &m.usdc.address, all).unwrap();
        m.submit(pool, &m.ana, WITHDRAW_COLLATERAL, &m.sndk.address, TOKENS)
            .unwrap();
        assert_eq!(m.balance(&m.sndk, &pool.address), 0);
        let left = pool.get_positions(&m.ana);
        assert!(left.collateral.is_empty() && left.liabilities.is_empty());
    }
    assert_eq!(m.balance(&m.sndk, &m.ana), 2 * TOKENS);
    let interest = 100 * USD - m.balance(&m.usdc, &m.ana);
    std::println!("The interest of a month is ${}.", amount(interest));
    proof(
        "Borrow against 10 real SNDK",
        "lends $575, one share a token",
        "lends $4,602, eight shares",
    );
}

/// The share count changes first, and the feed repeats the price of the day before. The pool without
/// SplitProof multiplies the latest of each.
#[test]
fn when_real_sndk_splits_only_the_pool_without_splitproof_ends_short() {
    let m = market(SPLIT - DAY / 2, (ONE, ONE, 0), BEFORE);
    let (sndk, share) = (&m.sndk.address, Symbol::new(&m.e, "SNDK"));
    let share = demo_feed::Asset::Other(share);
    let args = (&m.feed.address, &m.registry.address, sndk, &share, 0u32);
    let multiply = m.e.register(DemoMultiply, args);
    let pools = [&multiply, &m.oracle.address].map(|oracle| m.pool(oracle));
    let [alone, with] = &pools;
    // 10 tokens are worth $7,551.60.
    assert_eq!(m.borrow(alone, 4_000 * USD), Ok(()));
    assert_eq!(m.borrow(with, 4_000 * USD), Ok(()));

    m.report((ONE, 8 * ONE, SPLIT));
    m.e.ledger().set_timestamp(SPLIT - 90 * 60);
    m.publish(BEFORE);
    m.oracle.mark(sndk);
    m.e.ledger().set_timestamp(SPLIT);
    m.publish(BEFORE);
    // 80 shares at the price of 10: $60,412.80.
    assert_eq!(m.borrow(alone, 20_000 * USD), Ok(()));
    assert_eq!(m.borrow(with, 20_000 * USD), Err(NO_PRICE));
    assert!(m.oracle.try_reopen(sndk).is_err());

    m.publish(AFTER);
    assert_eq!(m.oracle.reopen(sndk).price, 71_928 * USD / 100);
    assert_eq!(m.borrow(with, 20_000 * USD), Err(NOT_ENOUGH_COLLATERAL));
    assert_eq!(m.borrow(with, 500 * USD), Ok(()));
    let short = pools.each_ref().map(|pool| m.short(pool));
    // $24,000 and half a day of interest, against $7,192.80.
    assert_eq!(short, [168_072_443_836, 0]);
    let [alone, with] = short.map(|short| format!("the pool ends ${} short", amount(short)));
    proof("Real SNDK splits 8 for 1", &alone, &with);
}

/// Robinhood Chain block 119120475. The pool exchanged 142.893294 USDG for
/// 0.199805367125040175 SNDK. This is a counterfactual input, not a trusted feed.
/// For the local experiment alone assume USDG at par and divide by eight shares.
#[test]
fn replay_first_observed_usdg_swap_on_the_stellar_snapshot() {
    let m = market(1_795_142_715, (ONE, ONE, 0), BEFORE);
    let sndk = &m.sndk.address;
    let ticker = demo_feed::Asset::Other(Symbol::new(&m.e, "SNDK"));
    let multiply = m.e.register(
        DemoMultiply,
        (&m.feed.address, &m.registry.address, sndk, &ticker, 0u32),
    );
    let control = m.pool(&multiply);
    let guarded = m.pool(&m.oracle.address);
    for pool in [&control, &guarded] {
        assert_eq!(m.borrow(pool, 4000 * USD), Ok(()));
    }
    m.e.ledger().set_timestamp(1_795_142_743);
    m.report((ONE, 8 * ONE, SPLIT));
    m.e.ledger().set_timestamp(SPLIT - 90 * 60);
    m.publish(BEFORE);
    m.oracle.mark(sndk);
    m.e.ledger().set_timestamp(SPLIT);
    m.publish(BEFORE);
    assert_eq!(m.borrow(&control, 20_000 * USD), Ok(()));
    assert_eq!(m.borrow(&guarded, 20_000 * USD), Err(NO_PRICE));
    assert!(m.oracle.try_reopen(sndk).is_err());
    m.e.ledger().set_timestamp(SPLIT + 14);
    let micros = 142_893_294i128 * ONE / 199_805_367_125_040_175;
    assert_eq!(micros, 715_162_440);
    m.publish(micros * 10 / 8);
    assert_eq!(m.oracle.reopen(sndk).price, 715_162_440 * 10);
    assert_eq!(m.borrow(&guarded, 20_000 * USD), Err(NOT_ENOUGH_COLLATERAL));
    assert_eq!(m.borrow(&guarded, 500 * USD), Ok(()));
    assert_eq!(m.short_at(&guarded, micros * 10), 0);
    assert_eq!(amount(m.short_at(&control, micros * 10)), "16,848.42");
    proof(
        "SNDK / USDG at +14s",
        &format!("short by {}", amount(m.short_at(&control, micros * 10))),
        "no shortfall",
    );
}
