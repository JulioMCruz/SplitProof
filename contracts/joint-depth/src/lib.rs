//! Stateless counterfactual for B on the pinned three-account Blend book.
//! No transfers or pool privileges. Only the joint exit changes.
#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, xdr::ToXdr, Address, BytesN, Env, Vec};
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
pub struct Advice {
    pub cut: u32,
    pub together: i128,
    pub account: i128,
    pub group: i128,
    pub deficit: i128,
    pub offer: i128,
    pub valuation: i128,
}

#[contract]
pub struct JointDepth;

#[contractimpl]
impl JointDepth {
    /// All amounts use seven decimals. Pinned request is 100 USDC for position B.
    pub fn quote_b(e: Env, book: MarketBook, cut: u32) -> Advice {
        assert!(cut <= 9_900 && book.positions.len() == 3);
        let digest: BytesN<32> = e.crypto().sha256(&book.clone().to_xdr(&e)).into();
        assert_eq!(digest, BytesN::from_array(&e, &BOOK_HASH));
        let ratio = (book.cf * book.lf).min(70_000_000_000_000);
        let valuation = |n: i128| (n * book.xlm / book.usd) * ratio / 100_000_000_000_000;
        let exit = |n: i128| n * 95 / 100 * 9 / 10;
        let mut debt = 0;
        let mut xlm = 0;
        let mut gap = 0;
        let mut room = 0;
        let mut account = 0;
        for (i, p) in book.positions.iter().enumerate() {
            debt += p.debt;
            xlm += p.xlm;
            let free = valuation(p.xlm).min(exit(p.quote)) - p.debt;
            gap += (-free).max(0);
            room += free.max(0);
            if i == 1 {
                account = free.max(0);
            }
        }
        let together = book.together * i128::from(10_000 - cut) / 10_000;
        let cap = valuation(xlm);
        let free = cap.min(exit(together)) - debt;
        let deficit = gap.max(-free);
        let group = if deficit > 0 { 0 } else { free.min(room) };
        Advice {
            cut,
            together,
            account,
            group,
            deficit,
            offer: 1_000_000_000.min(account).min(group),
            valuation: cap,
        }
    }
}

#[cfg(test)]
mod tests {
    extern crate std;
    use self::std::{format, string::String};
    use super::*;
    use soroban_sdk::{xdr::FromXdr, Bytes};
    fn book(e: &Env) -> MarketBook {
        MarketBook::from_xdr(
            e,
            &Bytes::from_slice(e, include_bytes!("../../committed/tests/fixtures/book.bin")),
        )
        .unwrap()
    }
    #[test]
    fn first_cut_and_pause() {
        let e = Env::default();
        let c = JointDepthClient::new(&e, &e.register(JointDepth, ()));
        let b = book(&e);
        let base = c.quote_b(&b, &0);
        let before = c.quote_b(&b, &4054);
        let after = c.quote_b(&b, &4055);
        assert_eq!(before.offer, 1_000_000_000);
        assert!(after.offer < before.offer);
        assert_eq!(after.valuation, base.valuation);
        assert_eq!(after.account, base.account);
        assert_eq!(c.quote_b(&b, &4500).offer, 534448539);
        let pause = c.quote_b(&b, &5500);
        assert_eq!(pause.offer, 0);
        assert_eq!(pause.deficit, 511016481);
        assert_eq!(c.quote_b(&b, &0).offer, base.offer);
    }
    #[test]
    fn wasm_joint_grid() {
        use std::fmt::Write;
        let e = Env::default();
        e.cost_estimate().budget().reset_unlimited();
        let wasm = include_bytes!("../../../web/public/wasm/joint_depth.wasm");
        let c = JointDepthClient::new(&e, &e.register(wasm.as_slice(), ()));
        let b = book(&e);
        let mut grid = String::from("cutBps,together,account,group,deficit,offer,valuation\n");
        for cut in 0..=9900 {
            let z = c.quote_b(&b, &cut);
            assert_eq!(z.cut, cut);
            writeln!(
                grid,
                "{cut},{},{},{},{},{},{}",
                z.together, z.account, z.group, z.deficit, z.offer, z.valuation
            )
            .unwrap();
        }
        let root = env!("CARGO_MANIFEST_DIR");
        if std::env::var_os("SPLITPROOF_EXPORT_B").is_some() {
            std::fs::write(format!("{root}/../../target/joint-grid.csv"), grid).unwrap();
        } else {
            assert!(
                grid == std::fs::read_to_string(format!("{root}/../../web/public/joint-grid.csv"))
                    .unwrap(),
                "B grid mismatch"
            );
        }
    }
    #[test]
    fn refuse_new_book_and_invalid_cut() {
        let e = Env::default();
        let c = JointDepthClient::new(&e, &e.register(JointDepth, ()));
        let mut b = book(&e);
        assert!(c.try_quote_b(&b, &9901).is_err());
        b.together += 1;
        assert!(c.try_quote_b(&b, &0).is_err());
    }
}
