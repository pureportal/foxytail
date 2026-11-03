use foxytail_discovery::{Advertisement, Candidate, browse};
use std::{
    sync::atomic::AtomicBool,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

#[test]
#[ignore = "Requires multicast on FOXYTAIL_DISCOVERY_TEST_ADDRESS"]
fn discovers_real_multicast_advertisement_and_stops_without_lingering_results() {
    let address = std::env::var("FOXYTAIL_DISCOVERY_TEST_ADDRESS")
        .unwrap()
        .parse()
        .unwrap();
    let id = Uuid::from_u128(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos(),
    );
    let candidate = Candidate::new(id, "https://media.example:8443", "Multicast fixture").unwrap();
    let advertisement = Advertisement::new(&candidate, address).unwrap();
    let found = browse(Duration::from_secs(3), None, &AtomicBool::new(false));
    advertisement.close().unwrap();
    assert!(found.unwrap().contains(&candidate));
    let after = browse(
        Duration::from_secs(2),
        Some(address),
        &AtomicBool::new(false),
    )
    .unwrap();
    assert!(!after.contains(&candidate));
    let start = Instant::now();
    assert!(
        browse(
            Duration::from_secs(12),
            Some(address),
            &AtomicBool::new(true)
        )
        .unwrap()
        .is_empty()
    );
    assert!(start.elapsed() < Duration::from_secs(1));
}
