use super::decision;
use crate::{
    error::{ApiError, ApiResult},
    integrations::indexer::{
        judge,
        models::{ReleaseCandidate, ReleaseSearchResult},
    },
};
use chrono::{DateTime, Utc};
use futures_util::TryStreamExt;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

const POINTS_PER_COVERED_EPISODE: i32 = 40;
const MOST_COUNTED_EPISODES: usize = 12;
const PACK_FOR_ONE_EPISODE_PENALTY: i32 = 250;
const CANDIDATES_KEPT: usize = 6;

fn coverage_points(candidate: &ReleaseCandidate, missing: &HashSet<(u32, u32)>) -> i32 {
    if candidate.release.episode.is_some() && candidate.assessment.traits.episodes.len() <= 1 {
        return POINTS_PER_COVERED_EPISODE;
    }
    let covered = missing
        .iter()
        .filter(|(season, episode)| {
            judge::covers(
                &candidate.release,
                &candidate.assessment.traits,
                *season,
                *episode,
            )
        })
        .count();
    let points = covered.min(MOST_COUNTED_EPISODES) as i32 * POINTS_PER_COVERED_EPISODE;
    if covered <= 1 {
        points - PACK_FOR_ONE_EPISODE_PENALTY
    } else {
        points
    }
}

pub(super) struct Ranked {
    pub search: ReleaseSearchResult,
    pub attempted: HashSet<Uuid>,
    pub complete: bool,
    pub oldest_publication: Option<DateTime<Utc>>,
}

pub(super) async fn ranked(
    connection: &mut sqlx::PgConnection,
    search: Uuid,
    request: Uuid,
    television: bool,
    missing: &HashSet<(u32, u32)>,
    now: DateTime<Utc>,
) -> ApiResult<Ranked> {
    let (total,next,complete):(i64,Option<i64>,bool)=sqlx::query_as("SELECT total,next_offset,next_offset IS NULL OR next_offset>=$3 FROM release_searches s WHERE s.id=$1 AND s.request_id=$2")
        .bind(search).bind(request).bind(super::RELEASES_CONSIDERED).fetch_one(&mut *connection).await?;
    let mut matching = Vec::new();
    if complete {
        let mut rows=sqlx::query_as::<_,(Value,bool)>("SELECT jsonb_build_object('id',c.id,'search_id',s.id,'indexer_id',s.indexer_id,'release',c.release,'assessment',c.assessment,'created_at',s.created_at),EXISTS(SELECT 1 FROM automatic_acquisitions previous WHERE previous.request_id=$2 AND previous.indexer_id=s.indexer_id AND previous.guid_hash=encode(sha256(convert_to(c.guid,'UTF8')),'hex') AND previous.state='dispatched') OR EXISTS(SELECT 1 FROM acquisitions a JOIN release_candidates old ON old.id=a.release_id JOIN release_searches old_search ON old_search.id=old.search_id WHERE a.request_id=$2 AND old_search.indexer_id=s.indexer_id AND old.guid=c.guid AND (a.status NOT IN ('cancelled','needs_attention','missing') OR a.details ? 'import_rejected')) FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.id=$1 AND (c.assessment->>'eligible')::boolean AND NOT EXISTS(SELECT 1 FROM request_upgrade_files u JOIN media_files f ON f.id=u.file_id JOIN import_journal j ON j.destination=f.path AND j.asset_kind='media' JOIN acquisitions owner ON owner.id=j.acquisition_id JOIN release_candidates owned ON owned.id=owner.release_id WHERE u.request_id=$2 AND lower(owned.release->>'title')=lower(c.release->>'title')) ORDER BY (c.assessment->>'score')::integer DESC,c.id")
            .bind(search).bind(request).fetch(&mut *connection);
        while let Some((value, previous)) = rows.try_next().await? {
            let candidate: ReleaseCandidate = serde_json::from_value(value).map_err(|_| {
                ApiError(
                    axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                    "invalid_release_candidate",
                )
            })?;
            if decision::matches(&candidate, television, missing, now) {
                matching.push((candidate, previous));
            }
        }
    }
    let oldest_publication = matching
        .iter()
        .filter(|(_, previous)| !*previous)
        .filter_map(|(candidate, _)| candidate.release.published_at)
        .min();
    if television {
        for (candidate, _) in &mut matching {
            candidate.assessment.score += coverage_points(candidate, missing);
        }
    }
    matching.sort_by_key(|(candidate, _)| std::cmp::Reverse(decision::rank(candidate)));
    let mut candidates = Vec::with_capacity(CANDIDATES_KEPT + 1);
    let mut attempted = HashSet::new();
    let mut available = 0;
    for (candidate, previous) in matching {
        if previous {
            if !attempted.is_empty() {
                continue;
            }
            attempted.insert(candidate.id);
        } else {
            available += 1;
        }
        candidates.push(candidate);
        if available == CANDIDATES_KEPT {
            break;
        }
    }
    Ok(Ranked {
        search: ReleaseSearchResult {
            id: search,
            total: total as u64,
            candidates,
            next_offset: next.map(|value| value as u32),
        },
        attempted,
        complete,
        oldest_publication,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::models::{IndexedRelease, ReleaseAssessment, ReleaseFormat};

    fn candidate(season: Option<u32>, episode: Option<u32>) -> ReleaseCandidate {
        ReleaseCandidate {
            id: Uuid::new_v4(),
            search_id: Uuid::new_v4(),
            indexer_id: Uuid::new_v4(),
            created_at: Utc::now(),
            release: IndexedRelease {
                title: "Show".into(),
                size: 1024,
                published_at: None,
                categories: vec![5000],
                passworded: false,
                inner_archive: false,
                language: None,
                release_group: None,
                imdb_id: None,
                tmdb_id: None,
                season,
                episode,
                subtitles: None,
            },
            assessment: ReleaseAssessment {
                eligible: true,
                review_required: false,
                score: 0,
                reasons: vec![],
                format: ReleaseFormat::Any,
                traits: Default::default(),
                breakdown: vec![],
                coverage: None,
                upgrade: None,
            },
        }
    }

    #[test]
    fn packs_win_when_many_episodes_are_missing_and_lose_for_one() {
        let many: HashSet<_> = (1..=5).map(|episode| (1, episode)).collect();
        assert!(
            coverage_points(&candidate(Some(1), None), &many)
                > coverage_points(&candidate(Some(1), Some(3)), &many)
        );
        let one: HashSet<_> = [(1, 3)].into_iter().collect();
        assert!(
            coverage_points(&candidate(Some(1), None), &one)
                < coverage_points(&candidate(Some(1), Some(3)), &one)
        );
        let other_season: HashSet<_> = [(2, 1), (2, 2)].into_iter().collect();
        assert!(coverage_points(&candidate(Some(1), None), &other_season) < 0);
    }

    #[test]
    fn broader_packs_outrank_narrower_ones_when_more_is_missing() {
        let missing: HashSet<_> = (1..=3)
            .flat_map(|season| (1..=6).map(move |episode| (season, episode)))
            .collect();
        let mut series = candidate(Some(1), None);
        series.assessment.traits =
            crate::integrations::indexer::release_name::parse("Show.S01-S03.1080p.WEB.x265-GROUP");
        assert!(
            coverage_points(&series, &missing)
                > coverage_points(&candidate(Some(1), None), &missing)
        );
        let mut double = candidate(Some(1), None);
        double.assessment.traits = crate::integrations::indexer::release_name::parse(
            "Show.S01E01E02.1080p.WEB.x265-GROUP",
        );
        let one: HashSet<_> = [(1, 2)].into_iter().collect();
        assert!(coverage_points(&double, &one) < 0);
    }
}
