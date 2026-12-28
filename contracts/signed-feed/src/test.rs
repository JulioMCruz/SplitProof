extern crate std;

use crate::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::testutils::Ledger;

const NOW: u64 = 1_798_445_500;

struct World<'a> {
    e: Env,
    key: SigningKey,
    feed: SignedFeedClient<'a>,
}

fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.ledger().set_timestamp(NOW);
    let key = SigningKey::from_bytes(&[7; 32]);
    let publisher = BytesN::from_array(&e, &key.verifying_key().to_bytes());
    let id = e.register(SignedFeed, (publisher,));
    World {
        feed: SignedFeedClient::new(&e, &id),
        key,
        e,
    }
}

impl World<'_> {
    fn sign(&self, asset: &str, price: i128, timestamp: u64) -> SignedPrice {
        let e = &self.e;
        let asset = Symbol::new(e, asset);
        let message = (Symbol::new(e, KIND), asset.clone(), price, timestamp).to_xdr(e);
        let bytes: std::vec::Vec<u8> = message.iter().collect();
        SignedPrice {
            asset,
            price,
            timestamp,
            signature: BytesN::from_array(e, &self.key.sign(&bytes).to_bytes()),
        }
    }

    fn last(&self, asset: &str) -> Option<PriceData> {
        self.feed
            .lastprice(&Asset::Other(Symbol::new(&self.e, asset)))
    }
}

#[test]
fn anyone_can_bring_a_signed_price() {
    let w = world();
    let prices = vec![
        &w.e,
        w.sign("SNDK", 839_989_720, NOW - 60),
        w.sign("NVDA", 1_379_200_000, NOW - 60),
    ];
    // Nobody signs the call itself.
    assert_eq!(w.feed.post(&prices), 2);
    let price = PriceData {
        price: 839_989_720,
        timestamp: NOW - 60,
    };
    assert_eq!(w.last("SNDK"), Some(price.clone()));
    let asset = Asset::Other(Symbol::new(&w.e, "SNDK"));
    assert_eq!(w.feed.assets().len(), 2);
    assert_eq!(w.feed.price(&asset, &(NOW - 60)), Some(price.clone()));
    assert_eq!(w.feed.price(&asset, &NOW), None);
    assert_eq!(w.feed.prices(&asset, &5), Some(vec![&w.e, price]));
    assert_eq!(w.feed.prices(&asset, &0), None);
    assert_eq!(w.last("AAPL"), None);
}

/// The signature came from the service itself, for a price it sold on testnet on December 28, 2026.
#[test]
fn it_accepts_what_the_service_signs() {
    let e = Env::default();
    e.ledger().set_timestamp(NOW);
    let id = e.register(SignedFeed, (BytesN::from_array(&e, &PUBLISHER),));
    let feed = SignedFeedClient::new(&e, &id);
    let signed = SignedPrice {
        asset: Symbol::new(&e, "SNDK"),
        price: 839_989_720,
        timestamp: 1_798_445_449,
        signature: BytesN::from_array(&e, &SIGNATURE),
    };
    assert_eq!(feed.post(&vec![&e, signed]), 1);
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_changed_price_is_refused() {
    let w = world();
    let mut signed = w.sign("SNDK", 839_989_720, NOW - 60);
    signed.price += 1;
    w.feed.post(&vec![&w.e, signed]);
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn a_signature_for_another_stock_is_refused() {
    let w = world();
    let mut signed = w.sign("SNDK", 839_989_720, NOW - 60);
    signed.asset = Symbol::new(&w.e, "NVDA");
    w.feed.post(&vec![&w.e, signed]);
}

#[test]
fn an_older_price_never_replaces_a_newer_one() {
    let w = world();
    assert_eq!(w.feed.post(&vec![&w.e, w.sign("SNDK", 100, NOW - 60)]), 1);
    assert_eq!(w.feed.post(&vec![&w.e, w.sign("SNDK", 200, NOW - 61)]), 0);
    assert_eq!(w.feed.post(&vec![&w.e, w.sign("SNDK", 200, NOW - 60)]), 0);
    assert_eq!(w.last("SNDK").unwrap().price, 100);
    assert_eq!(w.feed.assets().len(), 1);
}

#[test]
fn impossible_prices_are_refused() {
    let w = world();
    let post = |signed| w.feed.try_post(&vec![&w.e, signed]).unwrap_err().unwrap();
    let error = |error: FeedError| soroban_sdk::Error::from_contract_error(error as u32);
    let zero = post(w.sign("SNDK", 0, NOW));
    assert_eq!(zero, error(FeedError::InvalidPrice));
    let early = post(w.sign("SNDK", 100, NOW + 1));
    assert_eq!(early, error(FeedError::FromTheFuture));
}

const PUBLISHER: [u8; 32] = [
    30, 40, 190, 166, 4, 42, 222, 2, 110, 67, 165, 149, 81, 130, 61, 82, 253, 185, 99, 81, 240, 38,
    24, 158, 127, 73, 32, 115, 5, 104, 48, 216,
];
const SIGNATURE: [u8; 64] = [
    238, 77, 49, 5, 216, 58, 79, 78, 151, 229, 17, 153, 169, 245, 196, 69, 171, 105, 93, 84, 160,
    215, 24, 171, 77, 66, 203, 3, 7, 11, 142, 1, 108, 18, 51, 34, 153, 5, 142, 47, 206, 139, 113,
    162, 251, 9, 217, 120, 123, 130, 92, 34, 30, 76, 1, 130, 241, 229, 144, 205, 208, 237, 12, 8,
];
