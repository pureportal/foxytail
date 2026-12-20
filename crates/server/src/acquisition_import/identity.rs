use super::claims::FileClaims;
use crate::{
    AppState,
    metadata::providers::Patch,
    requests::scope::{ExpectedEpisode, RequestScope},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug)]
pub(super) struct IdentityIssue(pub &'static str);
impl std::fmt::Display for IdentityIssue {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}
impl std::error::Error for IdentityIssue {}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ImportChoice {
    pub file_index: u32,
    pub season: Option<u32>,
    #[serde(default)]
    #[schema(max_items = 100)]
    pub episodes: Vec<u32>,
    #[schema(max_items = 100)]
    pub members: Option<Vec<crate::television::numbering::EpisodeCoordinates>>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ImportConfirmation {
    #[schema(max_length = 128)]
    pub manifest_hash: String,
    pub identity_confirmed: bool,
    #[schema(max_items = 1000)]
    pub files: Vec<ImportChoice>,
}

pub(super) struct Match {
    pub file_index: usize,
    pub episodes: Vec<(u32, u32)>,
    pub members: Vec<crate::television::numbering::EpisodeCoordinates>,
    pub reviewed: bool,
}

pub(super) struct Skipped {
    pub file_index: usize,
    pub reason: &'static str,
}

pub(super) struct Validated {
    pub matches: Vec<Match>,
    pub skipped: Vec<Skipped>,
}

pub(super) fn reject(code: &'static str) -> anyhow::Error {
    anyhow::Error::new(IdentityIssue(code))
}

fn matches_ids(claims: &Value, expected: &Value) -> anyhow::Result<bool> {
    let mut matched = false;
    for (namespace, value) in expected
        .as_object()
        .ok_or_else(|| reject("import_identity_mismatch"))?
    {
        if let Some(actual) = claims.get(namespace) {
            if actual != value {
                return Err(reject("import_identity_mismatch"));
            }
            matched = true;
        }
    }
    Ok(matched)
}

pub(super) async fn validate(
    state: &AppState,
    request: Uuid,
    manifest: &[Value],
    details: &Value,
    release_verified: bool,
) -> anyhow::Result<Validated> {
    let (source, scope): (Value, Value) = sqlx::query_as(
        "SELECT coalesce(source_metadata,'null'::jsonb),scope FROM requests WHERE id=$1",
    )
    .bind(request)
    .fetch_one(&state.db)
    .await?;
    let scope: RequestScope = serde_json::from_value(scope)?;
    let source: Option<Patch> = serde_json::from_value(source)?;
    let expected:Vec<ExpectedEpisode>=sqlx::query_scalar::<_,Value>("SELECT jsonb_build_object('season',season,'episode',episode,'provider_id',provider_id,'title',title,'air_date',air_date) FROM request_episodes WHERE request_id=$1 ORDER BY season,episode").bind(request).fetch_all(&state.db).await?.into_iter().map(serde_json::from_value).collect::<Result<_,_>>()?;
    let confirmation: Option<ImportConfirmation> = details
        .get("import_confirmation")
        .map(|v| serde_json::from_value(v.clone()))
        .transpose()?;
    let hash = super::review::manifest_hash(details);
    if confirmation
        .as_ref()
        .is_some_and(|c| c.manifest_hash != hash || !c.identity_confirmed)
    {
        return Err(reject("import_manifest_changed"));
    }
    let tolerant =
        confirmation.is_none() && release_verified && manifest.len() > 1 && !expected.is_empty();
    let locked = details["import_selection"].as_array().map(|selection| {
        selection
            .iter()
            .filter_map(|entry| entry["file_index"].as_u64())
            .map(|index| index as usize)
            .collect::<std::collections::HashSet<_>>()
    });
    let owned: std::collections::HashSet<(u32, u32)> = if tolerant && locked.is_none() {
        crate::requests::coverage::episode_states(&mut *state.db.acquire().await?, request)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?
            .into_iter()
            .filter(|episode| episode.available)
            .map(|episode| (episode.season, episode.episode))
            .collect()
    } else {
        std::collections::HashSet::new()
    };
    let mut skipped = Vec::new();
    let mut selected: Vec<_> = if let Some(confirmation) = &confirmation {
        let mut indices = std::collections::HashSet::new();
        if confirmation.files.is_empty() || confirmation.files.len() > 1000 {
            return Err(reject("import_selection_invalid"));
        }
        for choice in &confirmation.files {
            if choice.file_index as usize >= manifest.len() || !indices.insert(choice.file_index) {
                return Err(reject("import_selection_invalid"));
            }
        }
        confirmation
            .files
            .iter()
            .map(|choice| (choice.file_index as usize, Some(choice)))
            .collect()
    } else {
        (0..manifest.len()).map(|index| (index, None)).collect()
    };
    if tolerant {
        selected.sort_by_key(|(index, _): &(usize, Option<&ImportChoice>)| {
            std::cmp::Reverse(manifest[*index]["size"].as_u64().unwrap_or(0))
        });
    }
    if let Some(locked) = &locked {
        selected.retain(|(index, _)| !tolerant || locked.contains(index));
    }
    let mut album_positions = std::collections::HashSet::new();
    let mut results = Vec::new();
    let mut covered = std::collections::HashSet::new();
    for (index, choice) in selected {
        let claims: FileClaims = serde_json::from_value(manifest[index]["claims"].clone())?;
        let matched = match &source {
            Some(source) => {
                matches_ids(&claims.external_ids, &source.external_ids)? || release_verified
            }
            None => true,
        };
        if expected.is_empty() {
            if scope != RequestScope::Title {
                return Err(reject("import_scope_unresolved"));
            }
            if !matched && confirmation.is_none() {
                return Err(reject("import_identity_review"));
            }
            if let Some(source) = &source
                && source.provider == "musicbrainz"
                && source.reference.entity == "release"
            {
                let list = source.fields["tracklist"]
                    .as_array()
                    .ok_or_else(|| reject("import_scope_unresolved"))?;
                let position = claims
                    .track
                    .as_deref()
                    .and_then(|s| s.split('/').next())
                    .and_then(|s| s.parse::<u32>().ok());
                let disc = claims
                    .disc
                    .as_deref()
                    .and_then(|s| s.split('/').next())
                    .and_then(|s| s.parse::<u32>().ok());
                if !album_positions.insert((disc, position)) {
                    return Err(reject("import_album_coverage"));
                }
                let expected = list
                    .iter()
                    .find(|track| {
                        track["position"].as_u64() == position.map(u64::from)
                            && track["disc"].as_u64() == disc.map(u64::from)
                    })
                    .ok_or_else(|| reject("import_album_coverage"))?;
                if let Some(id) = claims.external_ids["musicbrainz:recording"]["id"].as_str()
                    && expected["recording_id"] != id
                {
                    return Err(reject("import_identity_mismatch"));
                }
            }
            results.push(Match {
                file_index: index,
                episodes: Vec::new(),
                members: Vec::new(),
                reviewed: choice.is_some(),
            });
            continue;
        }
        let absolute = matches!(scope, RequestScope::AbsoluteEpisode { .. })
            || source
                .as_ref()
                .is_some_and(|source| source.provider == "anilist");
        let coverage = match super::episode_identity::resolve(
            &claims,
            &manifest[index],
            choice,
            &expected,
            absolute,
            matched,
        ) {
            Ok(coverage) => coverage,
            Err(error) if tolerant => {
                let reason = match error.downcast_ref::<IdentityIssue>().map(|issue| issue.0) {
                    Some("import_identity_review") => "unnumbered",
                    Some("import_episode_scope") => "outside_request",
                    _ => return Err(error),
                };
                skipped.push(Skipped {
                    file_index: index,
                    reason,
                });
                continue;
            }
            Err(error) => return Err(error),
        };
        if tolerant {
            let reason = if coverage
                .episodes
                .iter()
                .all(|episode| owned.contains(episode))
            {
                Some("already_in_library")
            } else if coverage
                .episodes
                .iter()
                .any(|episode| covered.contains(episode))
            {
                Some("duplicate_episode")
            } else {
                None
            };
            if let Some(reason) = reason {
                skipped.push(Skipped {
                    file_index: index,
                    reason,
                });
                continue;
            }
        }
        for (season, number) in &coverage.episodes {
            if !covered.insert((*season, *number)) {
                return Err(reject("import_episode_duplicate"));
            }
        }
        results.push(Match {
            file_index: index,
            episodes: coverage.episodes,
            members: coverage.members,
            reviewed: choice.is_some(),
        });
    }
    if let Some(source) = &source
        && source.provider == "musicbrainz"
        && source.reference.entity == "release"
    {
        let count = source.fields["tracklist"]
            .as_array()
            .ok_or_else(|| reject("import_scope_unresolved"))?
            .len();
        if count != results.len() {
            return Err(reject("import_album_coverage"));
        }
    }
    if source.as_ref().is_some_and(|source| {
        source.provider == "musicbrainz" && source.reference.entity == "release-group"
    }) {
        super::album::verify(manifest, &results, confirmation.is_some())?;
    }
    if tolerant && results.is_empty() {
        return Err(reject("import_identity_review"));
    }
    results.sort_by_key(|entry| entry.file_index);
    skipped.sort_by_key(|entry| entry.file_index);
    for entry in &mut results {
        entry.episodes.sort_unstable();
        entry.members.sort();
    }
    Ok(Validated {
        matches: results,
        skipped,
    })
}
