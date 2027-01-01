// This release fixes the *inputs*, never the result. The lender chooses this
// historical scenario by selecting the WASM. The issuer cannot replace its book.
// See web/src/underwrite.ts for the XDR and docs/UNDERWRITE.md for provenance.
const BOOK_HASH: [u8; 32] = [
    0x9b, 0x55, 0x51, 0xee, 0x72, 0x39, 0x72, 0xfd, 0x81, 0xfc, 0xe3, 0xbd, 0x39, 0xea, 0x65, 0x01,
    0x2e, 0x72, 0x6e, 0xe8, 0xd3, 0x85, 0x77, 0xea, 0xc0, 0xe6, 0x24, 0x62, 0x56, 0x30, 0x27, 0xb0,
];

#[contracttype]
#[derive(Clone)]
pub struct Position {
    pub account: Address,
    pub xlm: i128,
    pub debt: i128,
    pub quote: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct MarketBook {
    pub ledger: u32,
    pub pool: Address,
    pub positions: Vec<Position>,
    pub cf: i128,
    pub lf: i128,
    pub together: i128,
    pub xlm: i128,
    pub usd: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct Screen {
    pub book: BytesN<32>,
    pub ledger: u32,
    pub shock: u32,
    pub account: i128,
    pub group: i128,
    pub funded: i128,
    pub ceiling: i128,
}

// Same floors as the SDK at each conversion, including the two exit haircuts.
// Only called after validating the exact book hash. All magnitudes are bounded.
fn recompute(e: &Env, b: &MarketBook, shock: u32, certified: i128) -> Screen {
    assert!(shock <= 10_000 && b.positions.len() == 3);
    let digest: BytesN<32> = e.crypto().sha256(&b.to_xdr(e)).into();
    assert!(digest == BytesN::from_array(e, &BOOK_HASH));
    let factor = i128::from(10_000 - shock);
    let ratio = (b.cf * b.lf).min(70_000_000_000_000);
    let capacity = |xlm: i128, quote: i128| {
        let asset = xlm * b.xlm / b.usd;
        let value = (asset * factor / 10_000) * ratio / 100_000_000_000_000;
        let exit = (quote * factor / 10_000) * 95 / 100 * 9 / 10;
        value.min(exit)
    };
    let mut collateral = 0;
    let mut debt = 0;
    let mut total_room = 0;
    let mut deficit = false;
    let mut account = 0;
    for (i, p) in b.positions.iter().enumerate() {
        collateral += p.xlm;
        debt += p.debt;
        let delta = capacity(p.xlm, p.quote) - p.debt;
        if i == 0 {
            account = delta.max(0);
        }
        deficit |= delta < 0;
        total_room += delta;
    }
    let group = if deficit {
        0
    } else {
        (capacity(collateral, b.together) - debt)
            .max(0)
            .min(total_room)
    };
    // The certified maker bid backs two lots. Leave one unit for rounding.
    let funded = (certified / 2 - 1).clamp(0, 35_000_000);
    Screen {
        book: digest,
        ledger: b.ledger,
        shock,
        account,
        group,
        funded,
        ceiling: account.min(group).min(funded),
    }
}
