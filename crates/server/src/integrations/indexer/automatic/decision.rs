use crate::{
    integrations::indexer::{
        judge,
        models::{ReleaseCandidate, ReleasePolicy, ReleaseSearchResult},
    },
    wanted::models::resolution_class,
};
use chrono::{DateTime, Utc};
use std::collections::HashSet;
use uuid::Uuid;
#[cfg(test)]
mod tests;

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Decision {
    Wait,
    Select(Uuid),
    Review(&'static str),
}

pub(super) fn choose(
    search: &ReleaseSearchResult,
    television: bool,
    missing: &HashSet<(u32, u32)>,
    attempted: &HashSet<Uuid>,
    now: DateTime<Utc>,
    complete: bool,
) -> Decision {
    if !complete {
        return Decision::Review("automatic_search_incomplete");
    }
    let eligible = search
        .candidates
        .iter()
        .filter(|candidate| matches(candidate, television, missing, now))
        .collect::<Vec<_>>();
    if eligible.is_empty() {
        return Decision::Wait;
    }
    let mut candidates: Vec<&ReleaseCandidate> = eligible
        .iter()
        .copied()
        .filter(|candidate| !attempted.contains(&candidate.id))
        .collect();
    candidates.sort_by_key(|candidate| std::cmp::Reverse(rank(candidate)));
    let Some(best) = candidates.first() else {
        return if eligible
            .iter()
            .any(|candidate| attempted.contains(&candidate.id))
        {
            Decision::Review("automatic_release_already_submitted")
        } else {
            Decision::Wait
        };
    };
    if best.assessment.review_required {
        return Decision::Review("automatic_identity_review");
    }
    Decision::Select(best.id)
}

pub(super) fn matches(
    candidate: &ReleaseCandidate,
    television: bool,
    missing: &HashSet<(u32, u32)>,
    now: DateTime<Utc>,
) -> bool {
    candidate.assessment.eligible
        && candidate
            .release
            .published_at
            .is_none_or(|value| value <= now)
        && (!television
            || missing.iter().any(|(season, episode)| {
                judge::covers(
                    &candidate.release,
                    &candidate.assessment.traits,
                    *season,
                    *episode,
                )
            }))
}

pub(super) fn rank(candidate: &ReleaseCandidate) -> (u16, i32) {
    (
        candidate
            .assessment
            .traits
            .resolution
            .map_or(0, resolution_class),
        candidate.assessment.score,
    )
}

pub(super) fn hold(
    policy: &ReleasePolicy,
    best: &ReleaseCandidate,
    oldest_publication: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Option<&'static str> {
    let wanted = policy.resolution?;
    let fallback = rank(best).0 < wanted;
    let waiting = fallback
        && policy.fallback_after_hours > 0
        && oldest_publication.is_some_and(|published| {
            now - published < chrono::Duration::hours(i64::from(policy.fallback_after_hours))
        });
    waiting.then_some("automatic_waiting_for_wanted_quality")
}
