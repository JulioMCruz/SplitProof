//! The real BENJI, Franklin Templeton's fund, on a local copy of a few entries of Stellar's main
//! network. These tests never use the network: `tests/data/mainnet.json` holds the entries, each with
//! its key, and `web/src/snapshot.ts` reads them again for whoever wants to check.
//!
//! **Real, as on the main network:** the account that issues BENJI, with its switches. BENJI's own
//! contract. Circle's USDC, its contract and its issuer. The code of Blend's v2 pools. The rate of
//! every night of December 2026 until the 27th, and when it was paid.
//!
//! **Made up here:** the borrowers and the lender, and the BENJI and USDC they start with. Two pools
//! that run Blend's code, with a stand-in for its insurance fund. The value of a share, $1. The vault
//! and SplitProof run from this folder. **Every signature is made up, the one of BENJI's issuer too:
//! Franklin Templeton has approved nothing.**

extern crate std;

mod common;

use common::{fund::*, *};
use demo_backstop::DemoBackstop;
use demo_feed::{DemoFeed, DemoFeedClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        AccountEntry, AccountEntryExt, AccountFlags, AccountId, AlphaNum12, AssetCode12,
        LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey, LedgerKeyAccount, Limits,
        PublicKey, ScAddress, SequenceNumber, Thresholds, Uint256, WriteXdr,
    },
    Address, Bytes, BytesN, ContractExecutable, Env, Error, Executable, String, Symbol, TryIntoVal,
};
use splitproof_oracle::{Asset, Source, SplitProofOracle, SplitProofOracleClient};
use std::{boxed::Box, println};
use vault::{Vault, VaultClient};

#[allow(clippy::too_many_arguments)]
mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend_pool_v2.wasm");
}
use blend::{Client as Pool, Request, ReserveConfig};

const COPY: &str = "tests/data/mainnet.json";
const NIGHTS: &str = include_str!("data/benji-nights.txt");

const ISSUER: &str = "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
const BENJI: &str = "CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A";
const USDC: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
/// "Fixed v2.1", a Blend pool that is open on the main network.
const REAL_POOL: &str = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";

const SUPPLY: u32 = 0;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
/// What a Stellar asset answers when its issuer has not approved one of the two sides.
const NOT_APPROVED: u32 = 11;

const MILLION: i128 = 1_000_000 * UNIT;
/// December 1, 2026, in Unix seconds.
const DECEMBER: u64 = 1_796_083_200;

struct Market<'a> {
    /// The vault and SplitProof, with BENJI as the fund. Ana goes through the vault.
    f: Fund<'a>,
    /// Ben gives his shares to the pool as they are.
    ben: Address,
    usdc: StellarAssetClient<'a>,
    lender: Address,
    /// The code that the real pool runs.
    code: BytesN<32>,
}

/// The local copy, and two ordinary Stellar accounts in it that do not exist on the main network.
fn copy() -> (Env, [Address; 2]) {
    let mut copy = Env::from_ledger_snapshot_file(COPY).to_ledger_snapshot();
    let ids = [1, 2].map(|n| AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([n; 32]))));
    for account_id in ids.clone() {
        let key = LedgerKey::Account(LedgerKeyAccount {
            account_id: account_id.clone(),
        });
        let account = AccountEntry {
            account_id,
            balance: 10 * UNIT as i64,
            seq_num: SequenceNumber(0),
            num_sub_entries: 0,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: Thresholds([1, 0, 0, 0]),
            signers: Default::default(),
            ext: AccountEntryExt::V0,
        };
        let entry = LedgerEntry {
            last_modified_ledger_seq: copy.sequence_number,
            data: LedgerEntryData::Account(account),
            ext: LedgerEntryExt::V0,
        };
        copy.ledger_entries
            .push((Box::new(key), (Box::new(entry), None)));
    }
    let e = Env::from_ledger_snapshot(copy);
    let people = ids.map(|id| ScAddress::Account(id).try_into_val(&e).unwrap());
    (e, people)
}

/// Ana and Ben hold a million BENJI each, like any approved holder. The issuer has not approved the
/// vault yet.
fn market<'a>() -> Market<'a> {
    let (e, people) = copy();
    open(e, people)
}

fn open<'a>(e: Env, [ana, ben]: [Address; 2]) -> Market<'a> {
    // From here on nobody has to sign anything. Blend's constructor asks its admin to sign from
    // inside the deployment.
    e.mock_all_auths_allowing_non_root_auth();
    let benji = Address::from_str(&e, BENJI);
    let issuer = StellarAssetClient::new(&e, &benji);
    let usdc = StellarAssetClient::new(&e, &Address::from_str(&e, USDC));
    for who in [&ana, &ben] {
        issuer.trust(who);
        usdc.trust(who);
        issuer.set_authorized(who, &true);
        issuer.mint(who, &MILLION);
    }
    let lender = Address::generate(&e);
    usdc.mint(&lender, &MILLION);

    let name = String::from_str(&e, "Vault BENJI");
    let args = (&benji, Address::generate(&e), NIGHT, &name, &name);
    let vault = e.register(Vault, args);
    let feed = e.register(DemoFeed, (Address::generate(&e),));
    let oracle = e.register(SplitProofOracle, (Address::generate(&e), &feed));
    let Some(Executable::Wasm(code)) = Address::from_str(&e, REAL_POOL).executable() else {
        panic!("The real pool is not in the copy.");
    };
    let f = Fund {
        issuer,
        shares: TokenClient::new(&e, &benji),
        vault: VaultClient::new(&e, &vault),
        feed: DemoFeedClient::new(&e, &feed),
        oracle: SplitProofOracleClient::new(&e, &oracle),
        ana,
        e,
    };
    let m = Market {
        f,
        ben,
        usdc,
        lender,
        code,
    };
    m.publish();
    m
}

impl<'a> Market<'a> {
    /// A share of BENJI and a USDC are worth $1.
    fn publish(&self) {
        let dollar = demo_feed::Asset::Stellar(self.usdc.address.clone());
        self.f.feed.set_price(&dollar, &USD);
        self.f.publish(USD);
    }

    /// A new pool out of the code on the main network. It lends USDC at 90% of the value of
    /// `collateral`.
    fn pool(&self, oracle: &Address, collateral: &Address) -> Pool<'a> {
        let e = &self.f.e;
        let args = (
            Address::generate(e),
            String::from_str(e, "BENJI"),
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
            .deploy_contract(ContractExecutable::Wasm(self.code.clone()), args);
        let pool = Pool::new(e, &pool);
        let usdc = &self.usdc.address;
        for (index, asset, c_factor, l_factor) in
            [(0, collateral, 9_000_000, 0), (1, usdc, 0, 9_500_000)]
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
        self.submit(&pool, &self.lender, SUPPLY, usdc, MILLION / 2);
        pool
    }

    /// The issuer approves the vault, and Ana goes through it. The pool holds her vault tokens and
    /// reads SplitProof.
    fn with_the_vault(&self, loan: i128) -> Pool<'a> {
        let (ana, vault, oracle) = (&self.f.ana, &self.f.vault, &self.f.oracle);
        self.f.issuer.set_authorized(&vault.address, &true);
        let tokens = vault.deposit(ana, &MILLION);
        let share = Asset::Other(Symbol::new(&self.f.e, "FUND"));
        let expected = expect(ONE, USD);
        let rules = fund_rules();
        oracle.list(&vault.address, &share, &Source::Vault, &rules, &expected);
        let pool = self.pool(&oracle.address, &vault.address);
        self.submit(&pool, ana, SUPPLY_COLLATERAL, &vault.address, tokens);
        self.submit(&pool, ana, BORROW, &self.usdc.address, loan);
        pool
    }

    /// The issuer approves a pool, and Ben gives it his BENJI. It reads the value of a share.
    fn without_it(&self, loan: i128) -> Pool<'a> {
        let (ben, benji) = (&self.ben, &self.f.shares.address);
        let pool = self.pool(&self.f.feed.address, benji);
        self.f.issuer.set_authorized(&pool.address, &true);
        self.submit(&pool, ben, SUPPLY_COLLATERAL, benji, MILLION);
        self.submit(&pool, ben, BORROW, &self.usdc.address, loan);
        pool
    }

    fn submit(&self, pool: &Pool, who: &Address, request_type: u32, asset: &Address, amount: i128) {
        let request = Request {
            request_type,
            address: asset.clone(),
            amount,
        };
        pool.submit(who, who, who, &vec![&self.f.e, request]);
    }

    /// Pay the whole loan back. The interest comes on top of what was borrowed.
    fn repay(&self, pool: &Pool, who: &Address) {
        self.usdc.mint(who, &(100 * USD));
        let all = TokenClient::new(&self.f.e, &self.usdc.address).balance(who);
        self.submit(pool, who, REPAY, &self.usdc.address, all);
    }

    /// The BENJI in Ana's account after she paid back, left the pool and left the vault.
    fn ana_goes_home(&self, pool: &Pool) -> i128 {
        let (ana, vault) = (&self.f.ana, &self.f.vault);
        self.repay(pool, ana);
        let all = 2 * MILLION;
        self.submit(pool, ana, WITHDRAW_COLLATERAL, &vault.address, all);
        vault.withdraw(ana, &vault.balance(ana));
        self.f.shares.balance(ana)
    }

    /// The BENJI in Ben's account after he paid back and left the pool.
    fn ben_goes_home(&self, pool: &Pool) -> i128 {
        self.repay(pool, &self.ben);
        let benji = &self.f.shares.address;
        self.submit(pool, &self.ben, WITHDRAW_COLLATERAL, benji, 2 * MILLION);
        self.f.shares.balance(&self.ben)
    }

    /// The fund pays a night to the vault, and to the pool that holds shares, through BENJI's own
    /// contract. Returns what the pool gave to its insurance fund.
    fn pay(&self, plain: &Pool, rate: i128) -> i128 {
        let f = &self.f;
        f.pay(f.vault.total_shares() * rate / ONE);
        let night = f.shares.balance(&plain.address) * rate / ONE;
        f.issuer.mint(&plain.address, &night);
        assert_eq!(plain.gulp(&f.shares.address), night);
        night
    }
}

/// What the tests below stand on.
#[test]
fn the_copy_has_the_real_benji_usdc_and_blend() {
    let (e, _) = copy();
    let issuer = Address::from_str(&e, ISSUER);
    let ScAddress::Account(id) = ScAddress::from(&issuer) else {
        panic!("The issuer is an ordinary account.");
    };
    let entries = e.to_ledger_snapshot().ledger_entries;
    let account = entries
        .iter()
        .find_map(|(_, (entry, _))| match &entry.data {
            LedgerEntryData::Account(account) if account.account_id == id => Some(account.clone()),
            _ => None,
        });
    let switches = AccountFlags::RequiredFlag as u32
        | AccountFlags::RevocableFlag as u32
        | AccountFlags::ClawbackEnabledFlag as u32;
    assert_eq!(account.unwrap().flags, switches);

    // The address of BENJI's contract follows from the asset, and the issuer administers it.
    let asset = soroban_sdk::xdr::Asset::CreditAlphanum12(AlphaNum12 {
        asset_code: AssetCode12(*b"BENJI\0\0\0\0\0\0\0"),
        issuer: id,
    });
    let asset = Bytes::from_slice(&e, &asset.to_xdr(Limits::none()).unwrap());
    let benji = Address::from_str(&e, BENJI);
    let derived = e.deployer().with_stellar_asset(asset).deployed_address();
    assert_eq!(derived, benji);
    assert_eq!(benji.executable(), Some(Executable::StellarAsset));
    assert_eq!(StellarAssetClient::new(&e, &benji).admin(), issuer);
    let usdc = Address::from_str(&e, USDC);
    assert_eq!(usdc.executable(), Some(Executable::StellarAsset));
    let name = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    let name = String::from_str(&e, name);
    assert_eq!(TokenClient::new(&e, &usdc).name(), name);

    // A pool that is open there runs the code in `vendor`.
    let vendored = e.deployer().upload_contract_wasm(blend::WASM);
    let real = Address::from_str(&e, REAL_POOL).executable();
    assert_eq!(real, Some(Executable::Wasm(vendored)));
}

/// The approval at the end is made up: here it needs no signature from Franklin Templeton.
#[test]
fn benji_refuses_a_vault_that_its_issuer_has_not_approved() {
    let m = market();
    let (f, vault) = (&m.f, &m.f.vault.address);
    let refused = f.shares.try_transfer(&f.ana, vault, &MILLION);
    assert_eq!(refused, Err(Ok(Error::from_contract_error(NOT_APPROVED))));
    assert!(f.vault.try_deposit(&f.ana, &MILLION).is_err());
    assert_eq!(f.shares.balance(&f.ana), MILLION);
    assert_eq!(f.vault.total_supply(), 0);

    // Without the issuer's signature nobody can approve it.
    f.e.set_auths(&[]);
    assert!(f.issuer.try_set_authorized(vault, &true).is_err());
    f.e.mock_all_auths_allowing_non_root_auth();
    f.issuer.set_authorized(vault, &true);
    assert_eq!(f.e.auths()[0].0, Address::from_str(&f.e, ISSUER));
    assert_eq!(f.vault.deposit(&f.ana, &MILLION), MILLION - vault::KEPT);
}

/// The same loan twice, over the night of December 27, 2026. The issuer's approval of the vault and
/// of the pool, and its payment, are made up. The rate is the real one.
#[test]
fn one_night_of_benji_with_and_without_the_vault() {
    let m = market();
    let f = &m.f;
    let loan = 5_000 * USD;
    let (guarded, plain) = (m.with_the_vault(loan), m.without_it(loan));

    f.at(f.e.ledger().timestamp() + DAY);
    let night = m.pay(&plain, NIGHT);
    assert_eq!(night, 1_132_994_900);

    m.publish();
    assert_eq!(m.ben_goes_home(&plain), MILLION);
    // 1,000,113.30, less 0.0001 shares that stay in the vault for good.
    let back = m.ana_goes_home(&guarded);
    assert_eq!(back, 10_001_132_993_899);
    assert_eq!(back, MILLION + night - vault::KEPT - 1);
}

/// BENJI's issuer can take shares back from anybody. Its signature is made up here.
#[test]
fn when_the_issuer_takes_benji_back_the_price_falls_at_once() {
    let m = market();
    let f = &m.f;
    let pool = m.with_the_vault(400_000 * USD);
    let liquidate = || {
        let bid = vec![&f.e, m.usdc.address.clone()];
        let lot = vec![&f.e, f.vault.address.clone()];
        pool.try_new_auction(&0, &f.ana, &bid, &lot, &100).is_ok()
    };
    assert_eq!(f.price(), Some(USD));
    assert!(!liquidate());

    // Six tenths of them, and nobody tells the vault or SplitProof.
    f.issuer.clawback(&f.vault.address, &(MILLION * 6 / 10));
    assert_eq!(f.price(), Some(USD * 4 / 10));
    assert!(liquidate());
}

/// A loan that stays open from December 1 to 27, 2026, with the dividend of every one of those nights
/// at its real rate and time. The clock of the copy is put back to December 1 for it.
#[test]
fn every_night_of_december() {
    let nights: std::vec::Vec<_> = NIGHTS.lines().filter(|l| !l.starts_with('#')).collect();
    assert_eq!(nights.len(), 27);
    let nights = nights.iter().enumerate().map(|(index, line)| {
        let [date, rate, paid, _hash] = line.split(' ').collect::<std::vec::Vec<_>>()[..] else {
            panic!("{line}");
        };
        assert_eq!(
            date,
            std::format!("2026-12-{:02}", index + 1),
            "a night is missing"
        );
        (date, percent(rate), seconds(paid))
    });

    let (e, people) = copy();
    e.ledger().set_timestamp(DECEMBER);
    let m = open(e, people);
    let f = &m.f;
    let loan = 5_000 * USD;
    let (guarded, plain) = (m.with_the_vault(loan), m.without_it(loan));

    let (mut worth, mut lost) = (USD, 0);
    for (date, rate, paid) in nights {
        f.at(paid);
        lost += m.pay(&plain, rate);
        // The new shares do not count before there is a value from after they arrived.
        assert_eq!(f.price(), Some(worth), "{date}");
        f.at(paid + HOUR);
        m.publish();
        let before = worth;
        worth = f.reopen();
        assert_eq!(worth, USD * f.vault.total_shares() / MILLION, "{date}");
        assert!(worth > before, "{date}");
        // And the pool lends at that price.
        m.submit(&guarded, &f.ana, BORROW, &m.usdc.address, USD);
    }

    let data = plain.get_reserve(&f.shares.address).data;
    assert_eq!(data.backstop_credit, lost);
    let (ben, ana) = (m.ben_goes_home(&plain), m.ana_goes_home(&guarded));
    println!("1,000,000 BENJI from December 1 to 27, 2026, in units of 0.0000001:");
    println!("  Blend alone                {ben}, and {lost} for the insurance fund");
    println!("  Blend with SplitProof      {ana}");
    assert_eq!(ben, MILLION);
    assert_eq!(ana, 10_029_883_808_903);
}

/// A rate as the fund writes it, in percent, with 18 decimals.
fn percent(text: &str) -> i128 {
    let (whole, part) = text.split_once('.').unwrap();
    std::format!("{whole}{part:0<16}").parse().unwrap()
}

/// A moment of December 2026, such as `2026-12-01T23:09:31Z`, in Unix seconds.
fn seconds(text: &str) -> u64 {
    let part = |from: usize| text[from..from + 2].parse::<u64>().unwrap();
    assert!(text.starts_with("2026-12-") && text.ends_with('Z'));
    DECEMBER + (part(8) - 1) * DAY + part(11) * HOUR + part(14) * 60 + part(17)
}
