use super::{
    models::{IndexedRelease, ReleaseAssessment},
    release_name::normalized_title,
};
use crate::{metadata::providers::Patch, requests::scope::RequestScope};
#[cfg(test)]
mod tests;

const IDENTITY_REVIEW: &str = "identity_requires_review";

fn clear_review(assessment: &mut ReleaseAssessment, release: &IndexedRelease) {
    assessment.review_required = release.inner_archive;
    assessment
        .reasons
        .retain(|reason| reason != IDENTITY_REVIEW);
}

pub(crate) fn needs_identity_check(assessment: &ReleaseAssessment) -> bool {
    assessment.eligible
        && assessment
            .reasons
            .iter()
            .any(|reason| reason == IDENTITY_REVIEW)
}

pub(crate) fn apply_check(assessment: &mut ReleaseAssessment, verdict: &str) {
    if !needs_identity_check(assessment) {
        return;
    }
    match verdict {
        "same" => {
            assessment
                .reasons
                .retain(|reason| reason != IDENTITY_REVIEW);
            assessment
                .reasons
                .push("identity_confirmed_by_assistant".into());
            assessment.review_required = assessment
                .reasons
                .iter()
                .any(|reason| reason.ends_with("_requires_review"));
        }
        "different" => {
            assessment.eligible = false;
            assessment
                .reasons
                .push("identity_rejected_by_assistant".into());
        }
        _ => {}
    }
}

fn without_article(title: &str) -> &str {
    title.strip_prefix("the ").unwrap_or(title)
}

fn title_matches(source: &Patch, parsed: &str) -> bool {
    let parsed = without_article(parsed);
    let english = source.fields["original_language"]
        .as_str()
        .is_none_or(|language| language == "en");
    let without_country = parsed
        .rsplit_once(' ')
        .filter(|(_, country)| matches!(*country, "us" | "uk" | "au" | "nz" | "ca"))
        .map(|(name, _)| name)
        .filter(|_| source.reference.entity == "tv" && english);
    ["title", "original_title"]
        .iter()
        .filter_map(|field| source.fields[*field].as_str())
        .chain(source.aliases.iter().map(String::as_str))
        .map(normalized_title)
        .any(|name| {
            let name = without_article(&name);
            name == parsed || Some(name) == without_country
        })
}

fn verify_title(assessment: &mut ReleaseAssessment, release: &IndexedRelease, source: &Patch) {
    let imdb = source.external_ids[format!("imdb:{}", source.reference.entity)]["id"].as_str();
    let imdb_state = imdb.zip(release.imdb_id.as_deref()).map(|(a, b)| a == b);
    let tmdb_state = (source.provider == "tmdb")
        .then_some(release.tmdb_id.as_deref())
        .flatten()
        .map(|actual| actual == source.reference.id);
    if imdb_state == Some(false) || tmdb_state == Some(false) {
        assessment.eligible = false;
        assessment.reasons.push("provider_identity_mismatch".into());
        return;
    }
    let parsed = normalized_title(&assessment.traits.title);
    let title_matched = title_matches(source, &parsed);
    let known_title = source.fields["title"].is_string();
    let movie = source.reference.entity == "movie";
    let dated = matches!(source.reference.entity.as_str(), "movie" | "tv" | "anime");
    let expected_year = source.fields["year"].as_u64();
    let identity_matched = imdb_state == Some(true) || tmdb_state == Some(true);
    let year_conflict = dated
        && (movie || !identity_matched)
        && assessment
            .traits
            .year
            .zip(expected_year)
            .is_some_and(|(actual, expected)| u64::from(actual).abs_diff(expected) > 1);
    if year_conflict {
        assessment.eligible = false;
        assessment.reasons.push("year_mismatch".into());
        return;
    }
    if identity_matched {
        assessment.score += 200;
        assessment.reasons.push("provider_identity_matched".into());
        if !known_title || title_matched {
            clear_review(assessment, release);
        }
        return;
    }
    if !known_title {
        return;
    }
    if !title_matched {
        assessment.eligible = false;
        assessment.reasons.push("title_mismatch".into());
    } else if !movie || assessment.traits.year.is_some() {
        assessment.score += 150;
        assessment.reasons.push("title_year_matched".into());
        clear_review(assessment, release);
    } else if release
        .categories
        .iter()
        .any(|category| category / 1000 == 6)
    {
        assessment.score += 75;
        assessment.reasons.push("title_matched".into());
        clear_review(assessment, release);
    }
}

pub(super) fn assess(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    source: Option<&Patch>,
    scope: &RequestScope,
) {
    if let Some(source) = source {
        verify_title(assessment, release, source);
    }
    let spans_seasons =
        assessment.traits.last_season.is_some() || assessment.traits.complete_series;
    match scope {
        RequestScope::Season { season } | RequestScope::Episode { season, .. } => {
            if (release.season.is_none() && !assessment.traits.complete_series)
                || (matches!(scope, RequestScope::Episode { .. })
                    && release.episode.is_none()
                    && assessment.traits.episodes.is_empty()
                    && !spans_seasons)
            {
                assessment.review_required = true;
                assessment
                    .reasons
                    .push("episode_scope_requires_review".into());
            }
            let season_matches = if spans_seasons {
                assessment.traits.covers_season(*season)
            } else {
                release.season.is_none_or(|number| number == *season)
            };
            if !season_matches {
                assessment.eligible = false;
                assessment.reasons.push("season_mismatch".into());
            }
            let multiple = &assessment.traits.episodes;
            if let RequestScope::Episode { episode, .. } = scope
                && (if multiple.len() > 1 {
                    !multiple.contains(episode)
                } else {
                    release.episode.is_some_and(|number| number != *episode)
                })
            {
                assessment.eligible = false;
                assessment.reasons.push("episode_mismatch".into());
            }
        }
        RequestScope::AbsoluteEpisode { .. } => {
            assessment.review_required = true;
            assessment
                .reasons
                .push("absolute_numbering_requires_review".into());
        }
        RequestScope::Title
            if source.is_some_and(|source| source.reference.entity == "tv")
                && release.season.is_none()
                && !assessment.traits.complete_series =>
        {
            assessment.review_required = true;
            assessment
                .reasons
                .push("episode_scope_requires_review".into());
        }
        _ => {}
    }
    if source.is_some_and(|source| source.provider == "anilist") {
        assessment.review_required = true;
        if !assessment
            .reasons
            .iter()
            .any(|reason| reason == "absolute_numbering_requires_review")
        {
            assessment
                .reasons
                .push("absolute_numbering_requires_review".into());
        }
    }
}
