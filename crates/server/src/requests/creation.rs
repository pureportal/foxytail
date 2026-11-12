use super::scope::RequestScope;
use crate::{metadata::providers::Patch, requests::scope::ExpectedEpisode};

pub(crate) struct ResolvedRequest {
    pub title: String,
    pub kind: String,
    pub protected: bool,
    pub scope: RequestScope,
    pub source: Option<Patch>,
    pub episodes: Vec<ExpectedEpisode>,
    pub languages: Vec<String>,
}
use crate::{
    AppState,
    api::models::RequestCreated,
    auth::Identity,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde_json::json;
use uuid::Uuid;

pub(crate) fn languages(kind: &str, values: &[String]) -> ApiResult<Vec<String>> {
    if values.is_empty() {
        return Ok(Vec::new());
    }
    if !crate::books::is_book_kind(kind) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_request_languages",
        ));
    }
    crate::books::languages::requested(values).ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "invalid_request_languages",
    ))
}

pub(crate) async fn create(
    state: &AppState,
    identity: &Identity,
    input: &ResolvedRequest,
) -> ApiResult<RequestCreated> {
    let mut tx = state.db.begin().await?;
    let result = create_in(&mut tx, identity, input).await?;
    tx.commit().await?;
    Ok(result)
}

pub(crate) async fn create_in(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    input: &ResolvedRequest,
) -> ApiResult<RequestCreated> {
    let current =
        crate::auth::session_identity(connection, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
        || current.adult != identity.adult
    {
        return Err(crate::error::ApiError(
            axum::http::StatusCode::CONFLICT,
            "session_changed",
        ));
    }
    let policy =
        super::policy::storage::lock_policy(connection, identity.profile_id, input.protected)
            .await?;
    let current =
        crate::auth::session_identity(connection, identity.session_id, identity.profile_id).await?;
    if input.protected && !current.unlocked {
        return Err(crate::error::ApiError(
            axum::http::StatusCode::NOT_FOUND,
            "unavailable",
        ));
    }
    let identity = &current;
    let provider = input
        .source
        .as_ref()
        .map(|source| format!("{}:{}", source.provider, source.reference.entity));
    let external_id = input
        .source
        .as_ref()
        .map(|source| source.reference.id.clone());
    let scope = json!(input.scope);
    let title = input.title.split_whitespace().collect::<Vec<_>>().join(" ");
    let normalized: String = sqlx::query_scalar("SELECT lower($1)")
        .bind(&title)
        .fetch_one(&mut *connection)
        .await?;
    let key = json!([
        input.kind,
        input.protected.then_some(identity.profile_id),
        provider,
        external_id,
        scope,
        external_id.is_none().then_some(&normalized)
    ])
    .to_string();
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(key)
        .execute(&mut *connection)
        .await?;
    let existing: Option<(Uuid, String)> = sqlx::query_as("SELECT id,status FROM requests WHERE kind=$1 AND protected=$2 AND (NOT protected OR profile_id=$3) AND scope=$7 AND status NOT IN ('cancelled','rejected') AND (($4::text IS NOT NULL AND provider=$4 AND external_id=$5) OR ($4 IS NULL AND provider IS NULL AND external_id IS NULL AND lower(regexp_replace(btrim(title),'[[:space:]]+',' ','g'))=$6)) ORDER BY created_at,id LIMIT 1 FOR UPDATE")
        .bind(&input.kind).bind(input.protected).bind(identity.profile_id)
        .bind(&provider).bind(&external_id).bind(normalized).bind(&scope)
        .fetch_optional(&mut *connection).await?;
    let current =
        crate::auth::session_identity(connection, identity.session_id, identity.profile_id).await?;
    if input.protected && !current.unlocked {
        return Err(crate::error::ApiError(
            axum::http::StatusCode::NOT_FOUND,
            "unavailable",
        ));
    }
    let approved = identity.admin || policy.auto_approve;
    let (id, mut status) = if let Some(mut existing) = existing {
        if input.source.is_none() && matches!(input.scope, RequestScope::Season { .. }) {
            let stored: Vec<(i32, i32)> = sqlx::query_as(
                "SELECT season,episode FROM request_episodes WHERE request_id=$1 ORDER BY season,episode",
            )
            .bind(existing.0)
            .fetch_all(&mut *connection)
            .await?;
            let requested: Vec<_> = input
                .episodes
                .iter()
                .map(|episode| (episode.season as i32, episode.episode as i32))
                .collect();
            if stored != requested {
                return Err(crate::error::ApiError(
                    axum::http::StatusCode::CONFLICT,
                    "request_episodes_changed",
                ));
            }
        }
        let interested: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM request_interests WHERE request_id=$1 AND profile_id=$2)",
        )
        .bind(existing.0)
        .bind(identity.profile_id)
        .fetch_one(&mut *connection)
        .await?;
        if !interested {
            super::policy::quota::consume(connection, &policy, existing.0).await?;
        }
        if approved && existing.1 == "awaiting_approval" {
            super::record_change(connection, existing.0, "monitoring", None).await?;
            existing.1 = "monitoring".into();
        }
        let added: Vec<String> = sqlx::query_scalar("SELECT wanted FROM requests r CROSS JOIN unnest($2::text[]) AS wanted WHERE r.id=$1 AND NOT wanted=ANY(r.languages)")
            .bind(existing.0)
            .bind(&input.languages)
            .fetch_all(&mut *connection)
            .await?;
        if !added.is_empty() {
            let titles = input
                .source
                .as_ref()
                .map(|source| source.fields["edition_titles"].clone())
                .filter(serde_json::Value::is_object)
                .unwrap_or_else(|| json!({}));
            sqlx::query("UPDATE requests SET languages=languages||$2,source_metadata=CASE WHEN source_metadata IS NULL THEN NULL ELSE jsonb_set(source_metadata,'{fields,edition_titles}',coalesce(source_metadata->'fields'->'edition_titles','{}'::jsonb)||$3) END WHERE id=$1")
                .bind(existing.0)
                .bind(&added)
                .bind(titles)
                .execute(&mut *connection)
                .await?;
            if existing.1 == "available" {
                super::record_change(
                    connection,
                    existing.0,
                    "monitoring",
                    Some("languages_pending"),
                )
                .await?;
                existing.1 = "monitoring".into();
            }
        }
        existing
    } else {
        let id = Uuid::new_v4();
        super::policy::quota::consume(connection, &policy, id).await?;
        let status = if approved {
            "monitoring"
        } else {
            "awaiting_approval"
        }
        .to_owned();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,provider,external_id,protected,status,scope,source_metadata,languages) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
            .bind(id).bind(identity.profile_id).bind(&input.kind).bind(title)
            .bind(&provider).bind(&external_id).bind(input.protected).bind(&status).bind(&scope).bind(input.source.as_ref().map(|source| json!(source))).bind(&input.languages)
            .execute(&mut *connection).await?;
        for episode in &input.episodes {
            sqlx::query("INSERT INTO request_episodes(request_id,season,episode,provider_id,title,air_date) VALUES($1,$2,$3,$4,$5,$6)")
                .bind(id).bind(episode.season as i32).bind(episode.episode as i32).bind(&episode.provider_id).bind(&episode.title).bind(episode.air_date).execute(&mut *connection).await?;
        }
        sqlx::query("INSERT INTO request_history(request_id,status) VALUES($1,$2)")
            .bind(id)
            .bind(&status)
            .execute(&mut *connection)
            .await?;
        (id, status)
    };
    let interested = sqlx::query(
        "INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(id)
    .bind(identity.profile_id)
    .execute(&mut *connection)
    .await?
    .rows_affected();
    if interested != 0 {
        sqlx::query("INSERT INTO events(profile_id,protected,kind,payload) VALUES($1,$2,'request_created',$3)")
            .bind(identity.profile_id).bind(input.protected)
            .bind(json!({"request_id":id,"status":status}))
            .execute(&mut *connection).await?;
    }
    if super::coverage::refresh_in(connection, id).await? {
        status = "available".into();
    }
    Ok(RequestCreated { id, status })
}
