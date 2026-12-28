//! The real BENJI, Franklin Templeton's fund, on a local copy of a few entries of Stellar's main
//! network. These tests never use the network: `tests/data/mainnet.json` holds the entries, each with
//! its key, and `web/src/snapshot.ts` reads them again for whoever wants to check.
//!
//! **Real, as on the main network:** the account that issues BENJI, with its switches. BENJI's own
//! contract. Circle's USDC, its contract and its issuer. The code of Blend's v2.1 pools. The rate of
//! every dividend from December 28, 2025 to December 27, 2026, and when it was paid.
//!
//! **Made up here:** the borrowers and the lender, and the BENJI and USDC they start with. Two pools
//! that run Blend's code, with a stand-in for its insurance fund. The value of a share, $1, and its
//! fall in the crash. The vault and SplitProof run from this folder. **Every signature is made up, the one of BENJI's issuer too:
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
const YEAR: &str = include_str!("data/benji-year.txt");

const ISSUER: &str = "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
const BENJI: &str = "CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A";
const USDC: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
/// "Fixed v2.1", a Blend pool that is open on the main network.
const REAL_POOL: &str = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";

const SUPPLY: u32 = 0;
const WITHDRAW: u32 = 1;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
const FILL_LIQUIDATION: u32 = 6;
/// What a Stellar asset answers when its issuer has not approved one of the two sides.
const NOT_APPROVED: u32 = 11;
/// What Blend answers when a loan is healthy.
const HEALTHY_LOAN: u32 = 1211;
/// Blend keeps its interest rates with 12 decimals.
const RATE: i128 = 1_000_000_000_000;

const MILLION: i128 = 1_000_000 * UNIT;
/// January 1, 2025, in Unix seconds.
const NEW_YEAR: u64 = 1_735_689_600;

/// The crash: a loan against a million shares, and the value of a share the day after. A money fund has
/// fallen to $0.97 in a day, the Reserve Primary Fund on September 16, 2008.
const CRASH_LOAN: i128 = 840_000 * USD;
const CRASH: i128 = USD * 97 / 100;
/// How much of that loan is put up for sale, in percent. Blend takes what makes the rest healthy again.
const PART: u32 = 60;
/// The ledger of the sale in which the collateral is worth 1% more than the debt for the first time.
const WORTH_IT: u32 = 189;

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
    usdc.mint(&lender, &(2 * MILLION));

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
        self.submit(&pool, &self.lender, SUPPLY, usdc, MILLION);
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

    /// Ana borrows through the vault. The day after, a share is worth less and nobody announced a
    /// dividend. SplitProof says so at once, and somebody puts a part of her loan up for sale. Returns
    /// the pool, and the ledger in which the sale starts.
    fn crash(&self) -> (Pool<'a>, u32) {
        let f = &self.f;
        let pool = self.with_the_vault(CRASH_LOAN);
        f.at(f.e.ledger().timestamp() + DAY);
        self.publish();
        assert_eq!(self.sell(&pool), None);

        f.publish(CRASH);
        assert_eq!(f.price(), Some(CRASH));
        let start = self.sell(&pool).unwrap();
        (pool, start)
    }

    /// Whose loan it is, and what the pool holds for it.
    fn loan(&self, pool: &Pool) -> (&Address, TokenClient<'a>) {
        let asset = pool.get_reserve_list().get_unchecked(0);
        let alone = asset == self.f.shares.address;
        let who = if alone { &self.ben } else { &self.f.ana };
        (who, TokenClient::new(&self.f.e, &asset))
    }

    /// Put a part of the loan up for sale. Blend refuses when the loan is healthy.
    fn sell(&self, pool: &Pool) -> Option<u32> {
        let (e, (who, asset)) = (&self.f.e, self.loan(pool));
        let (bid, lot) = (vec![e, self.usdc.address.clone()], vec![e, asset.address]);
        match pool.try_new_auction(&0, who, &bid, &lot, &PART) {
            Ok(auction) => Some(auction.unwrap().block),
            Err(refused) => {
                assert_eq!(refused, Ok(Error::from_contract_error(HEALTHY_LOAN)));
                None
            }
        }
    }

    /// Some ledgers after the sale starts, `who` takes all of it in one transaction: takes over the
    /// debt, pays it, and keeps the collateral. Returns the dollars paid and the vault tokens or shares.
    fn fill(&self, pool: &Pool, start: u32, ledgers: u32, who: &Address) -> (i128, i128) {
        let (e, usdc, (borrower, asset)) = (&self.f.e, &self.usdc, self.loan(pool));
        e.ledger().set_sequence_number(start + ledgers);
        self.f.at(e.ledger().timestamp() + 5 * u64::from(ledgers));
        let dollars = 600_000 * USD;
        usdc.mint(who, &dollars);
        let requests = [
            (FILL_LIQUIDATION, borrower, 100),
            (REPAY, &usdc.address, dollars),
            (WITHDRAW_COLLATERAL, &asset.address, 2 * MILLION),
        ];
        let requests = requests.map(|(request_type, address, amount)| Request {
            request_type,
            address: address.clone(),
            amount,
        });
        pool.submit(who, who, who, &soroban_sdk::Vec::from_array(e, requests));
        (dollars - usdc.balance(who), asset.balance(who))
    }

    /// What Ana owes, and the vault tokens she has in the pool.
    fn position(&self, pool: &Pool) -> (i128, i128) {
        let positions = pool.get_positions(&self.f.ana);
        let usdc = pool.get_reserve(&self.usdc.address);
        let tokens = pool.get_reserve(&self.f.vault.address);
        let owed = positions.liabilities.get(usdc.config.index).unwrap_or(0);
        let held = positions.collateral.get(tokens.config.index).unwrap_or(0);
        (
            owed * usdc.data.d_rate / RATE,
            held * tokens.data.b_rate / RATE,
        )
    }

    /// The vault holds the shares it counts, and they cover all its tokens.
    fn the_vault_is_whole(&self) {
        let (vault, shares) = (&self.f.vault, &self.f.shares);
        let held = vault.total_shares();
        assert_eq!(shares.balance(&vault.address), held);
        assert!(vault.share_info().multiplier * vault.total_supply() <= held * ONE);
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

/// Blend's own contract, on the same loan at four moments of the sale. Nobody has to hurry: each ledger
/// offers another 0.5% of the collateral for the same debt, and after 200 of them, the same collateral
/// for less of the debt.
#[test]
fn the_sale_gets_better_for_the_buyer_every_ledger() {
    let at = |ledgers| {
        let m = market();
        let (pool, start) = m.crash();
        m.fill(&pool, start, ledgers, &Address::generate(&m.f.e))
    };
    let value = |tokens: i128| tokens * CRASH / UNIT;
    // The interest of some minutes is the only difference.
    let same = |one: i128, other: i128| (one - other).abs() < 5 * USD;
    let (debt, all) = at(200);
    let (paid, tokens) = at(100);
    assert!(same(paid, debt) && tokens == all / 2);
    let (paid, tokens) = at(300);
    assert!(same(paid, debt / 2) && tokens == all);

    // All of the collateral is worth 7.25% more than the debt. That is half of what the pool leaves
    // out when it lends: it counts 90% of the collateral, and a dollar of debt as 1/0.95.
    assert_eq!(value(all) * 10_000 / debt, 10_724);
    let gain = |ledgers| {
        let (paid, tokens) = at(ledgers);
        (value(tokens) - paid) * 10_000 / paid
    };
    assert!(gain(186) < 0 && gain(187) > 0);
    assert!(gain(WORTH_IT - 1) < 100 && gain(WORTH_IT) >= 100);
}

/// The whole way of a liquidation, until everybody is home. The issuer's approval of the liquidator is
/// made up, like the one of the vault.
#[test]
fn an_approved_liquidator_goes_home_with_benji() {
    let m = market();
    let f = &m.f;
    let (pool, start) = m.crash();
    let liquidator = Address::generate(&f.e);
    f.issuer.set_authorized(&liquidator, &true);
    let (owed, _) = m.position(&pool);

    let (paid, tokens) = m.fill(&pool, start, WORTH_IT, &liquidator);
    let shares = f.vault.withdraw(&liquidator, &tokens);
    m.the_vault_is_whole();
    let (left, collateral) = m.position(&pool);
    // The rest of her loan is healthy again. She pays it and goes home, and so does the lender.
    assert_eq!(m.sell(&pool), None);
    let ana = m.ana_goes_home(&pool);
    let everything = 2 * MILLION;
    m.submit(&pool, &m.lender, WITHDRAW, &m.usdc.address, everything);
    let lender = m.usdc.balance(&m.lender) - MILLION;
    m.the_vault_is_whole();

    println!("If a share of BENJI fell to $0.97, in units of 0.0000001:");
    println!("  Ana owes                   {owed}, against {MILLION} BENJI");
    println!("  The liquidator pays        {paid}");
    println!("    and goes home with       {shares} BENJI");
    println!("  Ana still owes             {left}");
    println!("    against                  {collateral} vault tokens");
    println!("    and goes home with       {ana} BENJI");
    println!("  The lender lent            {MILLION}");
    println!("    and goes home with       {lender}");

    // $504,175.41 for 526,789.87 BENJI, worth $510,986.18 that day: 1.35% more.
    assert_eq!((paid, shares), (5_041_754_057_507, 5_267_898_719_473));
    assert_eq!(shares * CRASH / UNIT, 5_109_861_757_888);
    assert_eq!(m.usdc.balance(&liquidator), 600_000 * USD - paid);
    assert_eq!(f.shares.balance(&liquidator), shares);
    assert_eq!(f.vault.balance(&liquidator), 0);
    // Between them they paid what she owed, and $3.16 of interest since then.
    assert_eq!((left, collateral), (3_361_169_371_670, 4_732_101_279_527));
    assert_eq!((paid + left - owed) * 100 / USD, 316);
    assert_eq!(m.position(&pool), (0, 0));
    assert_eq!(ana, 4_732_101_279_527);
    // The million, and $263.11 of interest.
    assert_eq!(lender, 10_002_631_086_260);
    // Nobody's shares are missing. The vault keeps its 0.0001.
    assert_eq!(f.vault.total_shares(), vault::KEPT);
    assert_eq!(ana + shares + vault::KEPT, MILLION);
}

/// The same crash and the same loan in Blend alone. A real fall is a fall in both, and in both the
/// lender gets everything back.
#[test]
fn the_lender_is_whole_after_a_crash_in_both_pools() {
    let [alone, with] = [false, true].map(|splitproof| {
        let m = market();
        let f = &m.f;
        let pool = if splitproof {
            m.with_the_vault(CRASH_LOAN)
        } else {
            m.without_it(CRASH_LOAN)
        };
        f.at(f.e.ledger().timestamp() + DAY);
        f.publish(CRASH);
        let start = m.sell(&pool).unwrap();
        let liquidator = Address::generate(&f.e);
        f.issuer.set_authorized(&liquidator, &true);
        m.fill(&pool, start, WORTH_IT, &liquidator);
        if splitproof {
            m.ana_goes_home(&pool);
        } else {
            m.ben_goes_home(&pool);
        }
        m.submit(&pool, &m.lender, WITHDRAW, &m.usdc.address, 2 * MILLION);
        // The other million never left the lender's account.
        m.usdc.balance(&m.lender) - MILLION
    });
    assert_eq!((alone, with), (10_002_631_086_260, 10_002_631_086_260));
    let [alone, with] = [alone, with].map(|back| {
        let (back, lent) = (amount(back), amount(MILLION));
        std::format!("the lender gets ${back} of ${lent}")
    });
    proof("A stress test: BENJI at $0.97", &alone, &with);
}

/// Anyone can win the vault's tokens. BENJI decides who gets shares for them.
#[test]
fn a_liquidator_without_approval_waits_for_the_issuer() {
    let m = market();
    let f = &m.f;
    let (pool, start) = m.crash();
    let liquidator = Address::generate(&f.e);
    let (_, tokens) = m.fill(&pool, start, WORTH_IT, &liquidator);

    assert!(f.vault.try_withdraw(&liquidator, &tokens).is_err());
    let refused = f.shares.try_transfer(&m.ben, &liquidator, &UNIT);
    assert_eq!(refused, Err(Ok(Error::from_contract_error(NOT_APPROVED))));
    assert_eq!(f.shares.balance(&liquidator), 0);
    assert_eq!(f.vault.balance(&liquidator), tokens);
    m.the_vault_is_whole();

    f.issuer.set_authorized(&liquidator, &true);
    let shares = f.vault.withdraw(&liquidator, &tokens);
    assert_eq!(f.shares.balance(&liquidator), shares);
    m.the_vault_is_whole();
}

/// Every night of December 2026 until the 27th, each with its own payment.
#[test]
fn every_night_of_december() {
    let nights = payments(NIGHTS);
    assert_eq!((nights.len(), gaps(&nights)), (27, std::vec![]));
    let (ben, ana) = hold_through(&nights);
    assert_eq!(ben, MILLION);
    assert_eq!(ana, 10_029_883_808_903);
}

/// The 365 days until December 27, 2026. Six of them have no payment of their own, because the one
/// beside them covers several nights.
#[test]
fn every_payment_of_a_year() {
    let year = payments(YEAR);
    let several = std::vec![
        ("2025-12-31", 2),
        ("2026-01-31", 2),
        ("2026-02-28", 2),
        ("2026-07-31", 3),
        ("2026-10-31", 2),
    ];
    assert_eq!((year.len(), gaps(&year)), (359, several));
    let (ben, ana) = hold_through(&year);
    assert_eq!(ben, MILLION);
    assert_eq!(ana, 10_367_848_289_482);
    let [alone, with] =
        [ben, ana].map(|shares| std::format!("the borrower gets ${}", amount(shares - MILLION)));
    proof("BENJI, the 359 payments of a year", &alone, &with);
}

/// Two loans that stay open from the day of the first payment to the last one, with every payment at its
/// real rate and time. The clock of the copy is put back for it. Returns the shares that Ben takes home
/// from Blend alone, and the ones that Ana takes home from Blend with SplitProof.
fn hold_through(payments: &[(&str, i128, u64)]) -> (i128, i128) {
    let (first, last) = (payments[0].0, payments[payments.len() - 1].0);
    let (e, people) = copy();
    e.ledger().set_timestamp(day(first));
    let m = open(e, people);
    let f = &m.f;
    let loan = 5_000 * USD;
    let (guarded, plain) = (m.with_the_vault(loan), m.without_it(loan));

    let (mut worth, mut lost) = (USD, 0);
    for &(date, rate, paid) in payments {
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
    println!("1,000,000 BENJI from {first} to {last}, in units of 0.0000001:");
    println!("  Blend alone                {ben}, and {lost} for the insurance fund");
    println!("  Blend with SplitProof      {ana}");
    m.the_vault_is_whole();
    (ben, ana)
}

/// The day, the rate and the moment of every payment in a list.
fn payments(list: &str) -> std::vec::Vec<(&str, i128, u64)> {
    let lines = list.lines().filter(|line| !line.starts_with('#'));
    lines
        .map(|line| {
            let [date, rate, paid, _hash] = line.split(' ').collect::<std::vec::Vec<_>>()[..]
            else {
                panic!("{line}");
            };
            (date, percent(rate), seconds(paid))
        })
        .collect()
}

/// The payments that are not followed by one of the next day, and how many days later the next one is.
fn gaps<'a>(payments: &[(&'a str, i128, u64)]) -> std::vec::Vec<(&'a str, u64)> {
    let pairs = payments.windows(2);
    pairs
        .map(|pair| (pair[0].0, (day(pair[1].0) - day(pair[0].0)) / DAY))
        .filter(|(_, days)| *days != 1)
        .collect()
}

/// A rate as the fund writes it, in percent, with 18 decimals.
fn percent(text: &str) -> i128 {
    let (whole, part) = text.split_once('.').unwrap();
    std::format!("{whole}{part:0<16}").parse().unwrap()
}

/// The start of a day of 2025 or 2026, such as `2026-12-01`, in Unix seconds. Neither is a leap year.
fn day(date: &str) -> u64 {
    let part = |from: usize, to: usize| date[from..to].parse::<u64>().unwrap();
    let months = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let days = (part(0, 4) - 2025) * 365 + months[part(5, 7) as usize - 1] + part(8, 10) - 1;
    NEW_YEAR + days * DAY
}

/// A moment such as `2026-12-01T23:09:31Z`, in Unix seconds.
fn seconds(text: &str) -> u64 {
    let part = |from: usize| text[from..from + 2].parse::<u64>().unwrap();
    assert!(text.ends_with('Z'));
    day(&text[..10]) + part(11) * HOUR + part(14) * 60 + part(17)
}
