use super::{claims::FileClaims, identity::ImportConfirmation};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    requests::scope::{ExpectedEpisode, RequestScope},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReviewFile {
    pub file_index: u32,
    pub path: String,
    pub fingerprint: String,
    pub claims: FileClaims,
    pub numbering_hint: Option<NumberingHint>,
    pub episode_members: Option<Vec<crate::television::numbering::EpisodeCoordinates>>,
    pub metadata_files: Option<Vec<ReviewSubtitle>>,
    pub subtitles: Vec<ReviewSubtitle>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NumberingHint {
    pub season: Option<u32>,
    pub episodes: Vec<u32>,
    pub absolute_episodes: Vec<u32>,
}

fn numbering_hint(path: &str, kind: &str, claims: &FileClaims) -> Option<NumberingHint> {
    if claims.season.is_some()
        || !claims.episodes.is_empty()
        || !claims.absolute_episodes.is_empty()
    {
        return None;
    }
    let parsed = crate::television::filename::parse(std::path::Path::new(path), kind)?;
    Some(NumberingHint {
        season: parsed.season.map(|value| value as u32),
        episodes: parsed
            .episodes
            .into_iter()
            .map(|value| value as u32)
            .collect(),
        absolute_episodes: parsed
            .absolute
            .into_iter()
            .map(|value| value as u32)
            .collect(),
    })
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReviewSubtitle {
    pub path: String,
    pub fingerprint: String,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EpisodeNumbering {
    Season,
    Absolute,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ImportReview {
    pub acquisition_id: Uuid,
    pub library_id: Uuid,
    pub request_id: Uuid,
    pub title: String,
    pub scope: RequestScope,
    pub episode_numbering: Option<EpisodeNumbering>,
    pub episodes: Vec<ExpectedEpisode>,
    pub manifest_hash: String,
    pub files: Vec<ReviewFile>,
    pub can_reinspect: bool,
}

#[utoipa::path(
    get,
    path = "/downloads/{downloadId}/import-review",
    operation_id = "get_import_review",
    tag = "downloads",
    summary = "Review a finished download",
    description = "Lists the files of a finished download that need a decision before import, with the reasons, for example an unexpected title or quality.",
    params(("downloadId" = Uuid, Path)),
    responses((status = 200, description = "OK", body = ImportReview)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(download): Path<Uuid>,
) -> ApiResult<Json<ImportReview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let (id,library_id,request_id,title,kind,scope,details):(Uuid,Uuid,Uuid,String,String,Value,Value)=sqlx::query_as("SELECT a.id,a.library_id,r.id,r.title,r.kind,r.scope,a.details FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id=$1 AND a.status='needs_attention' AND (NOT r.protected OR ($2 AND r.profile_id=$3))")
        .bind(download.to_string()).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&state.db).await?;
    let manifest = &details["import_manifest"];
    let entries = manifest
        .as_array()
        .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
    let mut files = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let path = entry["path"]
            .as_str()
            .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
        let claims = serde_json::from_value(entry["claims"].clone())
            .map_err(|_| ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
        files.push(ReviewFile {
            file_index: index as u32,
            path: path.into(),
            fingerprint: entry["fingerprint"]
                .as_str()
                .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?
                .into(),
            numbering_hint: if entry.get("episode_members").is_some() {
                None
            } else {
                numbering_hint(path, &kind, &claims)
            },
            episode_members: entry
                .get("episode_members")
                .cloned()
                .map(serde_json::from_value)
                .transpose()
                .map_err(|_| ApiError(StatusCode::CONFLICT, "import_not_ready"))?,
            metadata_files: entry
                .get("metadata_files")
                .cloned()
                .map(serde_json::from_value)
                .transpose()
                .map_err(|_| ApiError(StatusCode::CONFLICT, "import_not_ready"))?,
            claims,
            subtitles: serde_json::from_value(entry["subtitles"].clone())
                .map_err(|_| ApiError(StatusCode::CONFLICT, "import_not_ready"))?,
        });
    }
    let episodes: Vec<ExpectedEpisode> = sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('season',season,'episode',episode,'provider_id',provider_id,'title',title,'air_date',air_date) FROM request_episodes WHERE request_id=$1 ORDER BY season,episode")
        .bind(request_id).fetch_all(&state.db).await?.into_iter().map(serde_json::from_value).collect::<Result<_, _>>()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_scope"))?;
    let absolute: bool = sqlx::query_scalar(
        "SELECT scope->>'type'='absolute_episode' OR coalesce(source_metadata->>'provider'='anilist',false) FROM requests WHERE id=$1",
    )
    .bind(request_id)
    .fetch_one(&state.db)
    .await?;
    let episode_numbering = if episodes.is_empty() {
        None
    } else if absolute {
        Some(EpisodeNumbering::Absolute)
    } else {
        Some(EpisodeNumbering::Season)
    };
    let can_reinspect:bool=sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM import_journal WHERE acquisition_id=$1) AND NOT EXISTS(SELECT 1 FROM jobs WHERE payload->>'acquisition_id'=$1::text AND state='running')").bind(id).fetch_one(&state.db).await?;
    Ok(Json(ImportReview {
        acquisition_id: id,
        library_id,
        request_id,
        title,
        scope: serde_json::from_value(scope)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_scope"))?,
        episodes,
        episode_numbering,
        manifest_hash: manifest_hash(&details),
        files,
        can_reinspect,
    }))
}

pub(super) fn confirmation(details: &Value, confirmation: &ImportConfirmation) -> ApiResult<()> {
    details
        .get("import_manifest")
        .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
    let hash = manifest_hash(details);
    if confirmation.manifest_hash != hash || !confirmation.identity_confirmed {
        return Err(ApiError(StatusCode::CONFLICT, "import_manifest_changed"));
    }
    if confirmation.files.is_empty() || confirmation.files.len() > 1000 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "import_selection_invalid",
        ));
    }
    if let Some(selection) = details["import_selection"].as_array() {
        let mut previous: Vec<_> = selection
            .iter()
            .map(|entry| entry["file_index"].as_u64())
            .collect();
        let mut requested: Vec<_> = confirmation
            .files
            .iter()
            .map(|entry| Some(u64::from(entry.file_index)))
            .collect();
        previous.sort_unstable();
        requested.sort_unstable();
        if previous != requested {
            return Err(ApiError(StatusCode::CONFLICT, "import_selection_locked"));
        }
    }
    Ok(())
}

pub(super) fn manifest_hash(details: &Value) -> String {
    crate::security::digest(&serde_json::json!({"manifest":details["import_manifest"],"revision":details["import_review_revision"].as_u64().unwrap_or(0)}).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn filename_suggestions_never_mix_with_explicit_or_partial_numbering() {
        for explicit in [
            json!({"season":3}),
            json!({"episodes":[4]}),
            json!({"absolute_episodes":[12]}),
        ] {
            let mut value = json!({"title":null,"external_ids":{},"season":null,
                "episodes":[],"absolute_episodes":[],"duration":120.0});
            value
                .as_object_mut()
                .unwrap()
                .extend(explicit.as_object().unwrap().clone());
            let claims: FileClaims = serde_json::from_value(value).unwrap();
            assert!(numbering_hint("Show.S01E01E02.mkv", "series", &claims).is_none());
        }
        let claims: FileClaims = serde_json::from_value(json!({"title":null,"external_ids":{},
            "season":null,"episodes":[],"absolute_episodes":[],"duration":120.0}))
        .unwrap();
        let hint = numbering_hint("Show.S01E01E02.mkv", "series", &claims).unwrap();
        assert_eq!(hint.season, Some(1));
        assert_eq!(hint.episodes, vec![1, 2]);
        assert!(numbering_hint("Show.S01E01.S02E02.mkv", "series", &claims).is_none());
    }
}
