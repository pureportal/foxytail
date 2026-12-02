use crate::{
    AppState,
    catalog::sections,
    error::{ApiError, ApiResult},
    integrations::{Integration, indexer::monitor},
    metadata::{
        providers::{ContentScope, Reference},
        search::{models::ProviderRequestInput, scopes},
        transport,
    },
    requests::{creation, scope::RequestScope},
};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Progress {
    pub requested: i32,
    pub error: Option<&'static str>,
}

impl Progress {
    pub(super) fn failed(code: &'static str) -> Self {
        Self {
            requested: 0,
            error: Some(code),
        }
    }

    pub(super) fn record(&mut self, result: ApiResult<bool>) -> bool {
        match result {
            Ok(requested) => {
                self.requested += i32::from(requested);
                true
            }
            Err(ApiError(_, code)) => {
                self.error = Some(code);
                !matches!(code, "provider_rate_limited" | "provider_cooling_down")
            }
        }
    }
}

pub(super) async fn known(state: &AppState, entity: &str, id: &str) -> ApiResult<bool> {
    Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM auto_requested_titles WHERE entity=$1 AND tmdb_id=$2) OR EXISTS(SELECT 1 FROM requests WHERE provider='tmdb:'||$1 AND external_id=$2 AND resolution IS NULL AND NOT upgrade AND status NOT IN ('cancelled','rejected')) OR ($1='movie' AND EXISTS(SELECT 1 FROM movie_works w WHERE w.external_ids->'tmdb:movie'->>'id'=$2 AND EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id))) OR ($1='tv' AND EXISTS(SELECT 1 FROM tv_series s WHERE s.external_ids->'tmdb:tv'->>'id'=$2))")
        .bind(entity)
        .bind(id)
        .fetch_one(&state.db)
        .await?)
}

pub(super) async fn request(
    state: &AppState,
    integration: &Integration,
    profile: Uuid,
    (entity, id): (&str, &str),
    fallback_title: &str,
) -> ApiResult<bool> {
    let reference = Reference {
        entity: entity.into(),
        id: id.into(),
        locale: "en-US".into(),
    };
    let source = transport::fetch(state, integration, &reference, ContentScope::General).await?;
    let title = source.fields["title"]
        .as_str()
        .map(str::trim)
        .filter(|title| {
            !title.is_empty() && title.len() <= 300 && !title.chars().any(char::is_control)
        })
        .unwrap_or(fallback_title)
        .to_owned();
    let kind = match entity {
        "movie" => "movie",
        _ if sections::anime(&source) => "anime",
        _ => "series",
    };
    let episodes = if entity == "tv" {
        let input = ProviderRequestInput {
            integration_id: integration.id,
            reference,
            kind: kind.into(),
            scope: RequestScope::Title,
            protected: false,
            languages: Vec::new(),
            resolution: None,
        };
        match scopes::resolve(state, integration, &input, &source).await {
            Err(ApiError(_, "provider_episode_unavailable" | "provider_scope_unavailable")) => {
                return Ok(false);
            }
            episodes => episodes?,
        }
    } else {
        Vec::new()
    };
    let request = creation::ResolvedRequest {
        title,
        kind: kind.into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(source),
        episodes,
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    let mut tx = state.db.begin().await?;
    let created = creation::create_automatic(&mut tx, profile, &request).await?;
    sqlx::query("INSERT INTO auto_requested_titles(entity,tmdb_id,request_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING")
        .bind(entity)
        .bind(id)
        .bind(created.id)
        .execute(&mut *tx)
        .await?;
    monitor::automate(&mut tx, created.id).await?;
    tx.commit().await?;
    Ok(true)
}
