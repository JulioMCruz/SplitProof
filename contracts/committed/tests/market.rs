#![cfg(not(feature = "ticket"))]
use committed::{Actors, Market, MarketClient, Vote};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, Env,
};
use soroban_sdk::{xdr::ToXdr, BytesN};
// Clippy runs before make build in CI. Load generated fixtures only at test time.
fn wasm(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/../../target/wasm32v1-none/release/{name}.wasm",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("run make build first")
}

fn run(protected: bool, expire: bool) {
    let (e, id, people) = setup(protected);
    e.mock_all_auths();
    let addr = || Address::generate(&e);
    let c = MarketClient::new(&e, &id);
    let want = 35_000_000i128;
    c.seed();
    assert!(c.try_seed().is_err());
    assert!(c.try_draw(&people.first, &want).is_err());
    assert!(c.try_post(&48969057, &599).is_err());
    let terms = c.post(&48969057, &1100);
    assert!(c.try_post(&48969057, &1100).is_err());
    assert!(c.try_release().is_err());
    if expire {
        e.ledger().set_sequence_number(terms.expires - 450);
        assert!(c.try_draw(&people.first, &want).is_err());
        assert!(c.try_release().is_err());
        e.ledger().set_sequence_number(terms.expires);
        assert_eq!(c.release(), terms.budget);
        assert!(c.try_release().is_err());
        return;
    }
    if protected {
        assert!(c.try_draw(&people.first, &want).is_err());
        let vote = |n, t: committed::Terms| {
            let sk = SigningKey::from_bytes(&[n; 32]);
            let bytes: Vec<u8> = t.to_xdr(&e).iter().collect();
            Vote {
                key: BytesN::from_array(&e, &sk.verifying_key().to_bytes()),
                sig: BytesN::from_array(&e, &sk.sign(&bytes).to_bytes()),
            }
        };
        let a = vote(1, terms.clone());
        let b = vote(2, terms.clone());
        let mut wrong = terms.clone();
        wrong.stage = addr();
        assert!(c.try_certify(&a, &a).is_err());
        assert!(c.try_certify(&a, &vote(2, wrong)).is_err());
        assert_eq!(c.certify(&a, &b), 41868543);
        assert!(c.try_certify(&a, &b).is_err());
    }
    let x = c.draw(&people.first, &want);
    assert!(c.try_draw(&people.first, &want).is_err());
    assert!(c.try_start(&people.first).is_err());
    let y = c.draw(&people.second, &want);
    assert_eq!(x.paid, if protected { 20934270 } else { want });
    assert_eq!(y.paid, x.paid);
    assert!(y.debt <= y.cap);
    let block = c.start(&people.first);
    c.start(&people.second);
    let f = addr();
    e.ledger().set_sequence_number(block + 10);
    assert!(c.try_fill(&people.first, &f).is_err());
    let tick = if protected { 175 } else { 264 };
    e.ledger().set_sequence_number(block + tick);
    e.ledger()
        .set_timestamp(1798752100 + u64::from(tick + 1) * 5);
    assert!(c.try_fill(&people.first, &people.maker).is_err());
    let a = c.fill(&people.first, &f);
    assert!(c.try_fill(&people.first, &f).is_err());
    assert!(c.try_release().is_err());
    let b = c.fill(&people.second, &f);
    assert_eq!(b.remaining, terms.budget - a.received - b.received);
    assert_eq!(b.backstop == 0, protected);
    assert_eq!(b.returned > 0, protected);
    assert_eq!(c.release(), b.remaining);
    assert!(c.try_release().is_err());
}
#[test]
fn shared_budget() {
    run(true, false)
}
#[test]
fn control() {
    run(false, false)
}
#[test]
fn expiry_without_draw() {
    run(false, true)
}

fn setup(protected: bool) -> (Env, Address, Actors) {
    let e = Env::default();

    e.cost_estimate().budget().reset_unlimited();
    e.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    e.ledger().set_sequence_number(40000);
    e.ledger().set_timestamp(1798752100);
    e.ledger().set_min_persistent_entry_ttl(100000);
    let upload = |bin: &[u8]| {
        e.deployer()
            .upload_contract_wasm(Bytes::from_slice(&e, bin))
    };

    let addr = || Address::generate(&e);
    let people = Actors {
        first: addr(),
        second: addr(),
        lender: addr(),
        maker: addr(),
    };
    let backstop = e.register(wasm("demo_backstop").as_slice(), ());
    let create = || {
        e.register(
            Market,
            (
                &people,
                upload(&wasm("share_token")),
                upload(include_bytes!("../../../vendor/blend_pool_v2.wasm")),
                upload(&wasm("demo_feed")),
                &backstop,
                protected,
            ),
        )
    };
    let id = create();

    (e, id, people)
}

#[path = "../../qqq-stage/src/parts.rs"]
mod parts;
use parts::blend::Request;
use soroban_sdk::{
    testutils::{MockAuth, MockAuthInvoke},
    IntoVal, Val, Vec as SVec,
};

struct Trial {
    e: Env,
    id: Address,
    p: Actors,
    a: committed::Terms,
}
impl Trial {
    fn client(&self) -> MarketClient<'_> {
        MarketClient::new(&self.e, &self.id)
    }
    fn sign(
        &self,
        who: &Address,
        method: &'static str,
        args: SVec<Val>,
        children: &[MockAuthInvoke],
    ) {
        self.e.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.id,
                fn_name: method,
                args,
                sub_invokes: children,
            },
        }]);
    }
    fn transfer<'a>(
        &self,
        asset: &'a Address,
        from: &Address,
        to: &Address,
        n: i128,
    ) -> MockAuthInvoke<'a> {
        MockAuthInvoke {
            contract: asset,
            fn_name: "transfer",
            args: (from, to, n).into_val(&self.e),
            sub_invokes: &[],
        }
    }
    fn submit(
        &self,
        who: &Address,
        method: &'static str,
        args: SVec<Val>,
        ops: &[(u32, &Address, i128)],
        pay: &Address,
        amount: i128,
    ) {
        let mut req = SVec::new(&self.e);
        for &(request_type, address, amount) in ops {
            req.push_back(Request {
                request_type,
                address: address.clone(),
                amount,
            });
        }
        let to = if method == "fill" { &self.id } else { who };
        self.sign(
            who,
            method,
            args,
            &[MockAuthInvoke {
                contract: &self.a.pool,
                fn_name: "submit",
                args: (who, who, to, req).into_val(&self.e),
                sub_invokes: &[self.transfer(pay, who, &self.a.pool, amount)],
            }],
        );
    }
    fn vote(&self, i: u8, t: &committed::Terms) -> Vote {
        let key = SigningKey::from_bytes(&[i; 32]);
        let msg: Vec<u8> = t.clone().to_xdr(&self.e).iter().collect();
        Vote {
            key: BytesN::from_array(&self.e, &key.verifying_key().to_bytes()),
            sig: BytesN::from_array(&self.e, &key.sign(&msg).to_bytes()),
        }
    }
    fn certify(&self, t: &committed::Terms) {
        let a = self.vote(3, t);
        let b = self.vote(4, t);
        let args = (&a, &b).into_val(&self.e);
        self.sign(&self.p.maker, "certify", (&a, &b).into_val(&self.e), &[]);
        assert!(self.client().try_certify(&a, &b).is_err());
        self.sign(&self.p.lender, "certify", args, &[]);
        assert_eq!(self.client().certify(&a, &b), 41868543);
    }
    fn authorize_draw(&self, user: &Address) {
        self.submit(
            user,
            "draw",
            (user, 35_000_000i128).into_val(&self.e),
            &[(2, &self.a.stock, 688494), (4, &self.a.usd, 20934270)],
            &self.a.stock,
            688494,
        );
    }
    fn open_first() -> Self {
        let (e, id, p) = setup(true);
        let a = MarketClient::new(&e, &id).audit();
        assert_eq!(a.2, 0);
        // Read the immutable addresses from the constructor without enabling blanket authorization.
        let a = e.as_contract(&id, || {
            e.storage()
                .instance()
                .get::<_, committed::Terms>(&0u32)
                .unwrap()
        });
        let x = Self { e, id, p, a };
        let c = x.client();
        let l = &x.p.lender;
        let buyer = &x.p.maker;
        x.submit(
            l,
            "seed",
            ().into_val(&x.e),
            &[(0, &x.a.usd, 2000000000)],
            &x.a.usd,
            2000000000,
        );
        c.seed();
        x.sign(
            buyer,
            "post",
            (48969057i128, 36u32).into_val(&x.e),
            &[x.transfer(&x.a.usd, buyer, &x.id, 48969057)],
        );
        let t = c.post(&48969057, &36);
        x.certify(&t);
        let u = &x.p.first;
        x.authorize_draw(u);
        assert!(c.try_draw(u, &34_000_000).is_err());
        x.authorize_draw(u);
        assert_eq!(c.draw(u, &35_000_000).paid, 20934270);
        x
    }
    fn repay(&self, user: &Address) {
        self.submit(
            user,
            "repay",
            (user, 22000000i128).into_val(&self.e),
            &[(5, &self.a.usd, 22000000), (3, &self.a.stock, 10000000)],
            &self.a.usd,
            22000000,
        );
        assert!(self.client().repay(user, &22000000) >= 20934270);
    }
    fn authorize_release(&self, n: i128) {
        self.sign(
            &self.p.maker,
            "release",
            ().into_val(&self.e),
            &[self.transfer(&self.a.usd, &self.id, &self.p.maker, n)],
        );
    }
}
#[test]
fn scoped_renewal_invalidates_quorum_and_retains_escrow_after_expiry() {
    let x = Trial::open_first();
    let c = x.client();
    let old = c.terms();
    let until = old.expires + 25;
    let auth = |who: &Address, n: u32| x.sign(who, "renew", (n,).into_val(&x.e), &[]);
    auth(&x.p.lender, until);
    assert!(c.try_renew(&until).is_err());
    auth(&x.p.maker, old.expires);
    assert!(c.try_renew(&old.expires).is_err());
    auth(&x.p.maker, until);
    let fresh = c.renew(&until);
    assert_eq!(c.audit(), (until, false, 1, 48969057, false));
    x.authorize_draw(&x.p.second);
    assert!(c.try_draw(&x.p.second, &35000000).is_err());
    let a = x.vote(3, &old);
    let b = x.vote(4, &old);
    x.sign(&x.p.lender, "certify", (&a, &b).into_val(&x.e), &[]);
    assert!(c.try_certify(&a, &b).is_err());
    x.certify(&fresh);
    x.authorize_draw(&x.p.second);
    c.draw(&x.p.second, &35000000);
    x.e.ledger().set_sequence_number(until);
    x.authorize_release(48969057);
    assert!(c.try_release().is_err());
    x.repay(&x.p.first);
    assert_eq!(c.audit(), (until, true, 1, 48969057, true));
    x.authorize_release(48969057);
    assert!(c.try_release().is_err());
    x.repay(&x.p.second);
    x.authorize_release(48969057);
    assert_eq!(c.release(), 48969057);
    assert_eq!(c.audit().3, 0);
}
#[test]
fn scoped_single_borrower_can_settle_after_expiry() {
    let x = Trial::open_first();
    let c = x.client();
    let u = &x.p.first;
    let until = c.terms().expires;
    x.e.ledger().set_sequence_number(until);
    x.sign(&x.p.maker, "renew", (until + 60,).into_val(&x.e), &[]);
    assert!(c.try_renew(&(until + 60)).is_err());
    x.sign(&x.p.lender, "start", (u,).into_val(&x.e), &[]);
    let block = c.start(u);
    x.e.ledger().set_sequence_number(block + 175);
    let f = Address::generate(&x.e);
    let grant = || {
        x.submit(
            &f,
            "fill",
            (u, &f).into_val(&x.e),
            &[
                (6, u, 100),
                (5, &x.a.usd, 100000000),
                (3, &x.a.stock, 10000000),
            ],
            &x.a.usd,
            100000000,
        )
    };
    grant();
    assert!(c.try_fill(u, &x.p.lender).is_err());
    grant();
    let r = c.fill(u, &f);
    assert_eq!(r.backstop, 0);
    x.authorize_release(r.remaining);
    assert_eq!(c.release(), r.remaining);
}
#[cfg(feature = "rescue")]
#[test]
fn borrower_rescues_unfilled_auction_atomically_even_after_the_window() {
    for elapsed in [1, 400, 401] {
        let x = Trial::open_first();
        let c = x.client();
        let u = &x.p.first;
        let until = c.terms().expires;
        x.e.ledger().set_sequence_number(until);
        x.sign(&x.p.lender, "start", (u,).into_val(&x.e), &[]);
        let block = c.start(u);
        x.e.ledger().set_sequence_number(block + elapsed);
        x.e.ledger()
            .set_timestamp(x.e.ledger().timestamp() + 5 * u64::from(elapsed));
        let authorize = |who: &Address, n: i128| {
            x.submit(
                who,
                "repay",
                (u, n).into_val(&x.e),
                &[(5, &x.a.usd, n), (9, u, 0), (3, &x.a.stock, 10000000)],
                &x.a.usd,
                n,
            )
        };
        authorize(&x.p.maker, 22000000);
        assert!(c.try_repay(u, &22000000).is_err());
        authorize(u, 1000000);
        assert!(c.try_repay(u, &1000000).is_err());
        assert_eq!(c.audit(), (until, true, 1, 48969057, true));
        authorize(u, 22000000);
        assert!(c.repay(u, &22000000) >= 20934270);
        assert_eq!(c.audit(), (until, true, 0, 48969057, true));
        authorize(u, 22000000);
        assert!(c.try_repay(u, &22000000).is_err());
        x.authorize_release(48969057);
        assert_eq!(c.release(), 48969057);
    }
}

// A reader of a separately deployed Blend instance never obtains its admin's rights.
// Only registration uses blanket mock auth. Subsequent status calls have either
// no authorization or one scoped signer on that specific instance.
#[test]
fn independent_pool_requires_its_own_administrator() {
    let (e, _stage, people) = setup(true);
    let admin = Address::generate(&e);
    let oracle = Address::generate(&e);
    let backstop = e.register(wasm("demo_backstop").as_slice(), ());
    e.mock_all_auths_allowing_non_root_auth();
    let pool = e.register(
        include_bytes!("../../../vendor/blend_pool_v2.wasm").as_slice(),
        (
            &admin,
            soroban_sdk::String::from_str(&e, "Independent pool"),
            &oracle,
            1_000_000u32,
            4u32,
            0i128,
            &backstop,
            &backstop,
        ),
    );
    let c = parts::blend::Client::new(&e, &pool);
    let sign = |signer: &Address, status: u32| {
        e.mock_auths(&[MockAuth {
            address: signer,
            invoke: &MockAuthInvoke {
                contract: &pool,
                fn_name: "set_status",
                args: (status,).into_val(&e),
                sub_invokes: &[],
            },
        }]);
    };
    sign(&admin, 0);
    c.set_status(&0);
    assert_eq!(c.get_config().status, 0);
    e.mock_auths(&[]);
    assert!(c.try_set_status(&4).is_err());
    assert_eq!(c.get_config().status, 0);
    for outsider in [&people.first, &people.lender, &people.maker] {
        sign(outsider, 4);
        assert!(c.try_set_status(&4).is_err());
        assert_eq!(c.get_config().status, 0);
    }
    sign(&admin, 4);
    c.set_status(&4);
    assert_eq!(c.get_config().status, 4);
    assert_eq!(c.get_config().oracle, oracle);
}
