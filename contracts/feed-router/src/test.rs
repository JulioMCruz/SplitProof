extern crate std;

use crate::*;
use soroban_sdk::{testutils::Address as _, vec};

const NOW: u64 = 1_798_473_900;

/// A feed with one price in it, as many decimals as it is told, and prices in `base`.
mod stub {
    use crate::{Asset, PriceData};
    use soroban_sdk::{contract, contractimpl, symbol_short, vec, Env, Vec};

    #[contract]
    pub struct Stub;

    #[contractimpl]
    impl Stub {
        pub fn __constructor(e: Env, base: Asset, decimals: u32, asset: Asset, price: PriceData) {
            let state = (base, decimals, asset, price);
            e.storage().instance().set(&symbol_short!("state"), &state);
        }
        pub fn base(e: Env) -> Asset {
            state(&e).0
        }
        pub fn decimals(e: Env) -> u32 {
            state(&e).1
        }
        pub fn resolution(_e: Env) -> u32 {
            60
        }
        pub fn assets(e: Env) -> Vec<Asset> {
            vec![&e, state(&e).2]
        }
        pub fn lastprice(e: Env, asset: Asset) -> Option<PriceData> {
            let (_, _, known, price) = state(&e);
            (asset == known).then_some(price)
        }
        pub fn price(e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
            Self::lastprice(e, asset).filter(|price| price.timestamp == timestamp)
        }
        pub fn prices(e: Env, asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
            Self::lastprice(e.clone(), asset).map(|price| vec![&e, price])
        }
    }

    fn state(e: &Env) -> (Asset, u32, Asset, PriceData) {
        e.storage().instance().get(&symbol_short!("state")).unwrap()
    }
}

fn other(e: &Env, name: &str) -> Asset {
    Asset::Other(Symbol::new(e, name))
}

fn at_now(price: i128) -> PriceData {
    PriceData {
        price,
        timestamp: NOW,
    }
}

fn feed(e: &Env, base: &str, decimals: u32, asset: &str, price: i128) -> Address {
    let args = (other(e, base), decimals, other(e, asset), at_now(price));
    e.register(stub::Stub, args)
}

/// Stocks with 7 decimals. Dollars from Reflector, which uses 14 and calls them by their name.
fn router(e: &Env) -> (FeedRouterClient<'_>, Asset) {
    let stocks = feed(e, "USD", 7, "SNDK", 839_989_720);
    let reflector = feed(e, "USD", 14, "USDC", 99_984_454_403_637);
    let usdc = Asset::Stellar(Address::generate(e));
    let routes = vec![
        e,
        Route {
            asset: usdc.clone(),
            feed: reflector,
            name: other(e, "USDC"),
        },
    ];
    let id = e.register(FeedRouter, (stocks, routes));
    (FeedRouterClient::new(e, &id), usdc)
}

#[test]
fn each_question_goes_to_the_feed_that_knows() {
    let e = Env::default();
    let (router, usdc) = router(&e);
    let sndk = other(&e, "SNDK");
    // $0.99984 with 14 decimals becomes the same with 7, and keeps its date.
    let dollar = at_now(9_998_445);
    assert_eq!(router.lastprice(&usdc), Some(dollar.clone()));
    assert_eq!(router.price(&usdc, &NOW), Some(dollar.clone()));
    assert_eq!(router.price(&usdc, &(NOW - 1)), None);
    assert_eq!(router.prices(&usdc, &3), Some(vec![&e, dollar]));

    let share = at_now(839_989_720);
    assert_eq!(router.lastprice(&sndk), Some(share.clone()));
    assert_eq!(router.price(&sndk, &NOW), Some(share.clone()));
    assert_eq!(router.prices(&sndk, &3), Some(vec![&e, share]));

    assert_eq!(router.decimals(), 7);
    assert_eq!(router.resolution(), 60);
    assert_eq!(router.base(), other(&e, "USD"));
    assert_eq!(router.assets(), vec![&e, sndk, usdc]);
}

#[test]
fn an_asset_nobody_quotes_has_no_price() {
    let e = Env::default();
    let (router, _) = router(&e);
    let unknown = Asset::Stellar(Address::generate(&e));
    assert_eq!(router.lastprice(&unknown), None);
    // The other feed's own name for the dollar is not a route.
    assert_eq!(router.lastprice(&other(&e, "USDC")), None);
}

#[test]
fn fewer_decimals_are_filled_up() {
    let e = Env::default();
    let main = feed(&e, "USD", 14, "SNDK", 1);
    let (asset, name) = (other(&e, "DOLLAR"), other(&e, "USDC"));
    let routed = |price| {
        let route = Route {
            asset: asset.clone(),
            feed: feed(&e, "USD", 7, "USDC", price),
            name: name.clone(),
        };
        let id = e.register(FeedRouter, (&main, vec![&e, route]));
        FeedRouterClient::new(&e, &id).lastprice(&asset)
    };
    assert_eq!(routed(9_998_445), Some(at_now(99_984_450_000_000)));
    assert_eq!(routed(i128::MAX), None);
}

fn refused(e: &Env, routes: Vec<Route>, base: &str) -> bool {
    let main = feed(e, base, 7, "SNDK", 1);
    let deploy = || e.register(FeedRouter, (main, routes));
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(deploy)).is_err()
}

#[test]
fn feeds_in_another_currency_and_repeated_assets_are_refused() {
    let e = Env::default();
    let route = Route {
        asset: other(&e, "DOLLAR"),
        feed: feed(&e, "USD", 14, "USDC", 1),
        name: other(&e, "USDC"),
    };
    let once = vec![&e, route.clone()];
    assert!(!refused(&e, once.clone(), "USD"));
    assert!(refused(&e, once, "EUR"));
    assert!(refused(&e, vec![&e, route.clone(), route], "USD"));
}
