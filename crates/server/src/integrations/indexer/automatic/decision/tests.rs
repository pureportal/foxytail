use super::*;
use crate::integrations::indexer::models::{IndexedRelease, ReleaseAssessment, ReleaseFormat};

fn candidate(score: i32) -> ReleaseCandidate {
    ReleaseCandidate {
        id: Uuid::new_v4(),
        search_id: Uuid::new_v4(),
        indexer_id: Uuid::new_v4(),
        created_at: Utc::now(),
        release: IndexedRelease {
            title: "A verified release".into(),
            size: 1024,
            published_at: None,
            categories: vec![2000],
            passworded: false,
            inner_archive: false,
            language: None,
            release_group: None,
            imdb_id: Some("tt0012345".into()),
            tmdb_id: None,
            subtitles: None,
            season: None,
            episode: None,
        },
        assessment: ReleaseAssessment {
            eligible: true,
            review_required: false,
            score,
            reasons: vec![],
            format: ReleaseFormat::Any,
            traits: Default::default(),
            breakdown: Vec::new(),
            coverage: None,
            upgrade: None,
        },
    }
}

#[test]
fn requires_a_complete_search_and_unique_confident_winner() {
    let best = candidate(300);
    let id = best.id;
    let mut search = ReleaseSearchResult {
        id: Uuid::new_v4(),
        total: 2,
        next_offset: None,
        candidates: vec![best, candidate(200)],
    };
    let decide = |search: &ReleaseSearchResult| {
        choose(
            search,
            false,
            &HashSet::new(),
            &HashSet::new(),
            Utc::now(),
            true,
        )
    };
    assert_eq!(decide(&search), Decision::Select(id));
    search.candidates[1].assessment.score = 300;
    assert_eq!(decide(&search), Decision::Select(id));
    search.candidates[1].assessment.eligible = false;
    assert_eq!(decide(&search), Decision::Select(id));
    search.candidates[0].assessment.review_required = true;
    assert_eq!(
        decide(&search),
        Decision::Review("automatic_identity_review")
    );
    assert_eq!(
        choose(
            &search,
            false,
            &HashSet::new(),
            &HashSet::new(),
            Utc::now(),
            false
        ),
        Decision::Review("automatic_search_incomplete")
    );
}

#[test]
fn skips_available_episodes_and_previously_dispatched_guids() {
    let mut available = candidate(400);
    available.release.season = Some(1);
    available.release.episode = Some(1);
    let mut needed = candidate(300);
    needed.release.season = Some(1);
    needed.release.episode = Some(2);
    let wanted = needed.id;
    let mut search = ReleaseSearchResult {
        id: Uuid::new_v4(),
        total: 2,
        next_offset: None,
        candidates: vec![available, needed],
    };
    let missing = HashSet::from([(1, 2)]);
    assert_eq!(
        choose(&search, true, &missing, &HashSet::new(), Utc::now(), true),
        Decision::Select(wanted)
    );
    assert_eq!(
        choose(
            &search,
            true,
            &missing,
            &HashSet::from([wanted]),
            Utc::now(),
            true
        ),
        Decision::Review("automatic_release_already_submitted")
    );
    search.candidates[1].release.episode = None;
    assert_eq!(
        choose(&search, true, &missing, &HashSet::new(), Utc::now(), true),
        Decision::Select(wanted)
    );
    search.candidates[1].release.season = None;
    search.candidates[1].assessment.review_required = true;
    assert_eq!(
        choose(&search, true, &missing, &HashSet::new(), Utc::now(), true),
        Decision::Review("automatic_identity_review")
    );
}

fn at(resolution: u16, score: i32) -> ReleaseCandidate {
    let mut item = candidate(score);
    item.assessment.traits.resolution = Some(resolution);
    item
}

#[test]
fn wanted_quality_wins_over_a_higher_scoring_fallback() {
    let fallback = at(720, 900);
    let target = at(1080, 400);
    let id = target.id;
    let search = ReleaseSearchResult {
        id: Uuid::new_v4(),
        total: 2,
        next_offset: None,
        candidates: vec![fallback, target],
    };
    assert_eq!(
        choose(
            &search,
            false,
            &HashSet::new(),
            &HashSet::new(),
            Utc::now(),
            true
        ),
        Decision::Select(id)
    );
}

#[test]
fn a_fallback_waits_for_the_wanted_quality_for_the_configured_time() {
    let now = Utc::now();
    let recent = Some(now - chrono::Duration::hours(2));
    let old = Some(now - chrono::Duration::hours(30));
    let policy = ReleasePolicy {
        resolution: Some(1080),
        fallback_resolution: Some(720),
        fallback_after_hours: 24,
        ..Default::default()
    };
    let fallback = at(720, 500);
    assert_eq!(
        hold(&policy, &fallback, recent, now),
        Some("automatic_waiting_for_wanted_quality")
    );
    assert_eq!(hold(&policy, &fallback, old, now), None);
    assert_eq!(hold(&policy, &fallback, None, now), None);
    assert_eq!(hold(&policy, &at(1080, 100), recent, now), None);
    let impatient = ReleasePolicy {
        fallback_after_hours: 0,
        ..policy.clone()
    };
    assert_eq!(hold(&impatient, &fallback, recent, now), None);
    assert_eq!(
        hold(&ReleasePolicy::default(), &fallback, recent, now),
        None
    );
}

#[test]
fn multi_season_packs_only_match_seasons_they_contain() {
    let mut pack = candidate(300);
    pack.assessment.traits =
        crate::integrations::indexer::release_name::parse("Show.S01-S03.1080p.WEB-DL.x265-GROUP");
    pack.release.season = Some(1);
    let now = Utc::now();
    assert!(matches(&pack, true, &HashSet::from([(3, 4)]), now));
    assert!(!matches(&pack, true, &HashSet::from([(4, 1)]), now));
}

#[test]
fn waits_for_publication_and_never_selects_rejected_results() {
    let now = Utc::now();
    let mut result = candidate(300);
    result.release.published_at = Some(now + chrono::Duration::seconds(1));
    let mut search = ReleaseSearchResult {
        id: Uuid::new_v4(),
        total: 1,
        next_offset: None,
        candidates: vec![result],
    };
    assert_eq!(
        choose(&search, false, &HashSet::new(), &HashSet::new(), now, true),
        Decision::Wait
    );
    assert_eq!(
        choose(
            &search,
            false,
            &HashSet::new(),
            &HashSet::new(),
            now + chrono::Duration::seconds(1),
            true
        ),
        Decision::Select(search.candidates[0].id)
    );
    search.candidates[0].assessment.eligible = false;
    assert_eq!(
        choose(
            &search,
            false,
            &HashSet::new(),
            &HashSet::new(),
            now + chrono::Duration::days(1),
            true
        ),
        Decision::Wait
    );
}
