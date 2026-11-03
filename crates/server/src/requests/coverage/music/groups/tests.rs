use super::*;
use serde_json::json;

fn track(disc: &str, position: &str) -> Track {
    let release = Uuid::from_u128(100);
    let group = Uuid::from_u128(200);
    Track {
        release,
        item: Uuid::new_v4(),
        recording: None,
        disc: disc.split('/').next().unwrap().parse().ok(),
        position: position.split('/').next().unwrap().parse().ok(),
        metadata: json!({"musicbrainz_releaseid":release.to_string(),"musicbrainz_releasegroupid":group.to_string(),"disc":disc,"track":position}),
        external_ids: json!({}),
    }
}

#[test]
fn editions_require_complete_consistent_discs_and_tracks() {
    let group = Uuid::from_u128(200);
    let mut edition = Edition::default();
    assert!(!edition.complete());
    edition.include(track("1/2", "1/2"), group);
    edition.include(track("1/2", "2/2"), group);
    assert!(!edition.complete());
    edition.include(track("2/2", "1/1"), group);
    assert!(edition.complete());
    edition.include(track("1/2", "1/2"), group);
    assert!(edition.complete());
    assert_eq!(edition.items.len(), 4);
    assert_eq!(edition.positions(), 3);
    edition.include(track("1/2", "1/3"), group);
    assert!(!edition.complete());
}

#[test]
fn missing_totals_and_conflicting_disc_counts_do_not_establish_coverage() {
    let group = Uuid::from_u128(200);
    for (disc, position) in [("1", "1"), ("1/0", "1/1"), ("1/1", "1/0"), ("2/1", "1/1")] {
        let mut edition = Edition::default();
        edition.include(track(disc, position), group);
        assert!(!edition.complete());
    }
    let mut edition = Edition::default();
    edition.include(track("1/1", "1/1"), group);
    assert!(edition.complete());
    edition.include(track("1/2", "1/1"), group);
    assert!(!edition.complete());
}

#[test]
fn known_identity_and_projection_conflicts_cannot_fulfill_an_edition() {
    let group = Uuid::from_u128(200);
    let mut edition = Edition::default();
    let mut first = track("1/1", "1/1");
    first.recording = Some(Uuid::new_v4());
    edition.include(first, group);
    assert!(edition.complete());
    let mut conflicting = track("1/1", "1/1");
    conflicting.recording = Some(Uuid::new_v4());
    edition.include(conflicting, group);
    assert!(!edition.complete());
    let mut edition = Edition::default();
    let mut incorrect = track("1/1", "1/1");
    incorrect.metadata["musicbrainz_releasegroupid"] = json!(Uuid::new_v4());
    edition.include(incorrect, group);
    assert!(edition.items.is_empty());
    let mut incorrect = track("1/1", "1/1");
    incorrect.metadata["musicbrainz_releaseid"] = json!(Uuid::new_v4());
    edition.include(incorrect, group);
    assert!(edition.items.is_empty());
    let mut incorrect = track("1/1", "1/1");
    incorrect.position = Some(2);
    edition.include(incorrect, group);
    assert!(!edition.complete());
}
