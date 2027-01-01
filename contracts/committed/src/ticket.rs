include!("underwrite.rs");
// Separate testnet-only build. No public draw entry point.
// The issuer binds first borrower, assets, testnet pool, stage and escrow deadline
// through SHA-256 of the exact Terms XDR already certified by the two witnesses.
const ISSUER: [u8; 32] = [
    0x68, 0x45, 0x56, 0x06, 0x0b, 0x5f, 0x4f, 0xcd, 0x66, 0xe0, 0x5e, 0x1c, 0x24, 0x67, 0x34, 0x98,
    0x1f, 0x39, 0x43, 0x38, 0x43, 0xfd, 0x09, 0x44, 0xc9, 0xdc, 0xc2, 0xee, 0x73, 0x9d, 0x1a, 0x6f,
];
#[contracttype]
#[derive(Clone)]
pub struct Ticket {
    pub terms: BytesN<32>,
    pub proposal: BytesN<32>,
    pub maximum: i128,
    pub screen: Screen,
    pub accepted: bool,
}
fn terms_hash(e: &Env, a: &Terms) -> BytesN<32> {
    e.crypto().sha256(&a.clone().to_xdr(e)).into()
}
fn ticket_bytes(e: &Env, t: &Ticket) -> soroban_sdk::Bytes {
    let mut body = soroban_sdk::Bytes::from_slice(e, b"splitproof.cc/testnet/first/v1\n");
    body.append(&t.terms.clone().into());
    body.append(&t.proposal.clone().into());
    body.extend_from_slice(&t.maximum.to_be_bytes());
    body
}
#[contractimpl]
impl Market {
    /// Read-only stress analysis. Admission has a non-negotiable 38% floor.
    pub fn preview(e: Env, book: MarketBook, shock: u32) -> Screen {
        let a = Self::terms(e.clone());
        let certified: i128 = e.storage().instance().get(&2u32).unwrap();
        assert!(certified == ceiling(a.budget));
        recompute(&e, &book, shock, certified)
    }
    /// One lender-approved proposal per funded stage, even after settlement.
    pub fn admit(
        e: Env,
        proposal: BytesN<32>,
        maximum: i128,
        signature: BytesN<64>,
        book: MarketBook,
        shock: u32,
    ) -> Ticket {
        let a = Self::terms(e.clone());
        a.people.lender.require_auth();
        let store = e.storage().instance();
        assert!(a.protected && !store.has(&30u32));
        let shared: i128 = store.get(&2u32).unwrap();
        assert!(shock >= 3800 && shared == ceiling(a.budget));
        let screen = recompute(&e, &book, shock, shared);
        assert!(maximum > 0);
        let t = Ticket {
            terms: terms_hash(&e, &a),
            proposal,
            maximum,
            accepted: maximum <= screen.ceiling,
            screen,
        };
        e.crypto().ed25519_verify(
            &BytesN::from_array(&e, &ISSUER),
            &ticket_bytes(&e, &t),
            &signature,
        );
        // Commit a verifiable denial without consuming the admission slot.
        if t.accepted {
            store.set(&30u32, &t);
        }
        t
    }
    /// Positive = paid. Negative outcomes are committed denials with zero transfer.
    /// -1 amount, -2 consumed, -3 proposal, -4 invalidated terms.
    pub fn execute(e: Env, proposal: BytesN<32>, want: i128) -> i128 {
        let a = get(&e);
        a.people.first.require_auth();
        let store = e.storage().instance();
        let t: Ticket = store.get(&30u32).unwrap();
        if t.proposal != proposal {
            return -3;
        }
        if store.has(&31u32) {
            return -2;
        }
        if terms_hash(&e, &a) != t.terms || e.ledger().sequence() + runway(&e) >= a.expires {
            return -4;
        }
        if want <= 0 || want > t.maximum {
            return -1;
        }
        store.set(&31u32, &true);
        let loan = Self::lend(e, a.people.first, want);
        assert_eq!(loan.paid, want);
        loan.paid
    }
}
