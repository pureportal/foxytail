use super::*;
use crate::integrations::indexer::{models::ReleasePolicy, policy};
use serde_json::json;

#[test]
fn only_matching_provider_ids_clear_identity_review() {
    let source:Patch=serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"movie","id":"12345","locale":"en-US"},"fields":{},"external_ids":{"imdb:movie":{"id":"tt0012345"}},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
    for (id, eligible, review) in [
        (Some("tt0012345"), true, false),
        (Some("tt9999999"), false, true),
        (None, true, true),
    ] {
        let release:IndexedRelease=serde_json::from_value(json!({"title":"Movie.1080p","size":1024,"categories":[2000],"passworded":false,"inner_archive":false,"imdb_id":id})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[2000], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Title,
            None,
        );
        assert_eq!(assessment.eligible, eligible);
        assert_eq!(assessment.review_required, review);
        if !review {
            assert!(
                !assessment
                    .reasons
                    .iter()
                    .any(|reason| reason == "identity_requires_review")
            );
        }
    }
}

#[test]
fn explicit_television_scopes_and_absolute_numbering_require_sufficient_evidence() {
    let source:Patch=serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"tv","id":"12345","locale":"en-US"},"fields":{},"external_ids":{"imdb:tv":{"id":"tt0012345"}},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
    for (season, episode, scope, eligible, review) in [
        (
            Some(1),
            Some(2),
            RequestScope::Episode {
                season: 1,
                episode: 2,
            },
            true,
            false,
        ),
        (
            Some(1),
            None,
            RequestScope::Episode {
                season: 1,
                episode: 2,
            },
            true,
            true,
        ),
        (
            None,
            Some(2),
            RequestScope::Episode {
                season: 1,
                episode: 2,
            },
            true,
            true,
        ),
        (
            Some(2),
            Some(2),
            RequestScope::Episode {
                season: 1,
                episode: 2,
            },
            false,
            false,
        ),
        (
            Some(1),
            Some(3),
            RequestScope::Episode {
                season: 1,
                episode: 2,
            },
            false,
            false,
        ),
        (
            Some(1),
            None,
            RequestScope::Season { season: 1 },
            true,
            false,
        ),
        (None, None, RequestScope::Title, true, true),
        (
            Some(1),
            Some(2),
            RequestScope::AbsoluteEpisode { episode: 2 },
            true,
            true,
        ),
    ] {
        let release:IndexedRelease=serde_json::from_value(json!({"title":"Show.1080p","size":1024,"categories":[5000],"passworded":false,"inner_archive":false,"imdb_id":"tt0012345","season":season,"episode":episode})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[5000], None);
        assess(&mut assessment, &release, Some(&source), &scope, None);
        assert_eq!(assessment.eligible, eligible, "{scope:?}");
        assert_eq!(assessment.review_required, review, "{scope:?}");
    }
}

#[test]
fn translated_titles_and_country_suffixes_identify_a_release() {
    let check = |entity: &str, title: &str| {
        let source: Patch = serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":entity,"id":"12345","locale":"en-US"},"fields":{"title":"The Workshop","year":1968},"aliases":["Die Nacht der silbernen Flut"],"external_ids":{},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
        let release: IndexedRelease = serde_json::from_value(json!({"title":title,"size":1024,"categories":[2000],"passworded":false,"inner_archive":false,"season":1})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[2000], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Title,
            None,
        );
        assessment.eligible
    };
    assert!(check(
        "movie",
        "Die.Nacht.der.silbernen.Flut.1968.German.DL.1080p.BluRay.x264-GRP"
    ));
    assert!(!check(
        "movie",
        "Die.Nacht.der.silbernen.Flut.1990.German.DL.1080p.BluRay.x264-GRP"
    ));
    assert!(!check(
        "movie",
        "Die.Nacht.1968.German.DL.1080p.BluRay.x264-GRP"
    ));
    assert!(check("tv", "The.Workshop.US.S01E01.1080p.WEB-DL.H.264-GRP"));
    assert!(check("tv", "Workshop.S01E01.1080p.WEB-DL.H.264-GRP"));
    assert!(!check(
        "movie",
        "The.Workshop.US.1968.1080p.WEB-DL.H.264-GRP"
    ));
}

#[test]
fn foreign_titles_reject_same_named_country_versions_and_other_years() {
    let check = |title: &str| {
        let source: Patch = serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"tv","id":"1000004","locale":"en-US"},"fields":{"title":"Aurelia","original_title":"アウレリア","original_language":"ja","year":2011},"aliases":[],"external_ids":{},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
        let release: IndexedRelease = serde_json::from_value(json!({"title":title,"size":1024,"categories":[5070],"passworded":false,"inner_archive":false,"season":1})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[5070], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Title,
            None,
        );
        (assessment.eligible, assessment.reasons)
    };
    let (eligible, reasons) = check("Aurelia.US.S01E01.1080p.WEB.H264-GRP");
    assert!(!eligible);
    assert!(reasons.contains(&"title_mismatch".to_owned()));
    let (eligible, reasons) = check("Aurelia.2019.S01E01.1080p.WEB.H264-GRP");
    assert!(!eligible);
    assert!(reasons.contains(&"year_mismatch".to_owned()));
    assert!(check("Aurelia.2011.S01E01.1080p.BluRay.x264-GRP").0);
}

#[test]
fn adult_movies_match_their_title_without_a_year_only_in_adult_categories() {
    let source: Patch = serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"movie","id":"1000005","locale":"en-US"},"fields":{"title":"Midnight Garden: A Hardcore Parody","year":2012},"aliases":[],"external_ids":{},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
    let check = |title: &str, category: u32| {
        let release: IndexedRelease = serde_json::from_value(json!({"title":title,"size":1024,"categories":[category],"passworded":false,"inner_archive":false})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[category], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Title,
            None,
        );
        assessment
    };
    let adult = check(
        "Midnight.Garden.A.Hardcore.Parody.XXX.720p.WEB.x264-GRP",
        6040,
    );
    assert!(adult.eligible);
    assert!(!adult.review_required);
    assert!(adult.reasons.contains(&"title_matched".to_owned()));
    let regular = check("Midnight.Garden.A.Hardcore.Parody.720p.WEB.x264-GRP", 2040);
    assert!(regular.eligible);
    assert!(regular.review_required);
    let other = check("Midnight.Garden.XXX.720p.WEB.x264-GRP", 6040);
    assert!(!other.eligible);
    assert!(other.reasons.contains(&"title_mismatch".to_owned()));
}

#[test]
fn provider_ids_on_a_differently_named_release_need_an_identity_check() {
    let source: Patch = serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"movie","id":"1000002","locale":"en-US"},"fields":{"title":"Reign of the Tidekeepers","year":2019},"aliases":["Le Règne des Tidekeepers"],"external_ids":{"imdb:movie":{"id":"tt10000002"}},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
    let check = |title: &str| {
        let release: IndexedRelease = serde_json::from_value(json!({"title":title,"size":1024,"categories":[2000],"passworded":false,"inner_archive":false,"imdb_id":"tt10000002","tmdb_id":"1000002"})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[2000], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Title,
            None,
        );
        assessment
    };
    let named = check("Reign.of.the.Tidekeepers.2019.1080p.BluRay.x264-GRP");
    assert!(named.eligible && !named.review_required);
    let combined = check("The.Rise.and.Return.of.Tidekeeper.2019.German.DL.1080p.BluRay.AV1");
    assert!(combined.eligible);
    assert!(combined.review_required);
    assert!(
        combined
            .reasons
            .contains(&"provider_identity_matched".to_owned())
    );
}

#[test]
fn assistant_verdicts_settle_every_review() {
    let release: IndexedRelease = serde_json::from_value(json!({"title":"Lodestar.Cubed.1992.1080p","size":1024,"categories":[2000],"passworded":false,"inner_archive":false})).unwrap();
    let pending = || policy::assess(&release, &ReleasePolicy::default(), &[2000], None);
    let mut same = pending();
    same.reasons.push("episode_scope_requires_review".into());
    settle(&mut same, Verdict::Same);
    assert!(same.eligible && !same.review_required);
    assert_eq!(same.reasons, ["identity_confirmed_by_assistant"]);
    let mut different = pending();
    settle(&mut different, Verdict::Different);
    assert!(!different.eligible);
    assert!(
        different
            .reasons
            .contains(&"identity_rejected_by_assistant".to_owned())
    );
}

#[test]
fn only_a_confirmed_release_gets_past_a_name_year_or_id_mismatch() {
    let source: Patch = serde_json::from_value(json!({"provider":"tmdb","reference":{"entity":"tv","id":"1000004","locale":"en-US"},"fields":{"title":"Aurelia","original_language":"ja","year":2011},"aliases":[],"external_ids":{},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"})).unwrap();
    let check = |title: &str, tmdb_id: Option<&str>, verdict: Option<Verdict>| {
        let release: IndexedRelease = serde_json::from_value(json!({"title":title,"size":1024,"categories":[5070],"passworded":false,"inner_archive":false,"season":1,"tmdb_id":tmdb_id})).unwrap();
        let mut assessment = policy::assess(&release, &ReleasePolicy::default(), &[5070], None);
        assess(
            &mut assessment,
            &release,
            Some(&source),
            &RequestScope::Season { season: 1 },
            verdict,
        );
        assessment
    };
    for (title, tmdb_id, mismatch) in [
        ("Aureria.S01.1080p.WEB.H264-GRP", None, "title_mismatch"),
        ("Aurelia.2019.S01.1080p.WEB.H264-GRP", None, "year_mismatch"),
        (
            "Aurelia.S01.1080p.WEB.H264-GRP",
            Some("77"),
            "provider_identity_mismatch",
        ),
    ] {
        for verdict in [None, Some(Verdict::Different)] {
            let rejected = check(title, tmdb_id, verdict);
            assert!(!rejected.eligible, "{title}");
            assert!(
                rejected.reasons.contains(&mismatch.to_owned()),
                "{title} {:?}",
                rejected.reasons
            );
        }
        let confirmed = check(title, tmdb_id, Some(Verdict::Same));
        assert!(confirmed.eligible, "{title} {:?}", confirmed.reasons);
        assert!(!confirmed.reasons.contains(&mismatch.to_owned()), "{title}");
    }
}
