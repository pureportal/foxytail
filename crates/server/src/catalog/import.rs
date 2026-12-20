use crate::{
    AppState,
    artwork::models::{ArtworkKind, Target},
    auth,
    error::{ApiError, ApiResult},
    integrations,
    metadata::{self, providers::Reference},
    provider_operations,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CatalogImportInput {
    pub integration_id: Uuid,
    #[schema(max_length = 40)]
    pub kind: String,
    pub reference: Reference,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CatalogImportResult {
    pub item_id: Uuid,
    pub target_kind: ArtworkKind,
    pub target_id: Uuid,
    pub artwork_operation_id: Uuid,
}

async fn library(connection: &mut sqlx::PgConnection, id: Uuid, kind: &str) -> ApiResult<()> {
    let holds_kind: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.kind=$2) FROM libraries l WHERE l.id=$1 FOR SHARE")
            .bind(id)
            .bind(kind)
            .fetch_optional(connection)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if !holds_kind || !matches!(kind, "movie" | "series" | "anime") {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_entity_mismatch",
        ));
    }
    Ok(())
}

#[utoipa::path(
    post,
    path = "/libraries/{id}/import",
    operation_id = "import_library_catalog",
    tag = "libraries",
    summary = "Import a library catalogue",
    description = "Imports watch states and favorites from a catalogue file exported from another media server.",
    params(("id"=Uuid,Path)),
    request_body=CatalogImportInput,
    responses((status = 200, description = "OK", body = CatalogImportResult)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Imports a catalogue file exported from another media server"})))
)]
pub async fn import(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<CatalogImportInput>,
) -> ApiResult<Json<CatalogImportResult>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let kind = input.kind.clone();
    library(&mut *state.db.acquire().await?, id, &kind).await?;
    let integration = integrations::get(&state, input.integration_id).await?;
    if !input.reference.matches_item(&integration.kind, &kind) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_entity_mismatch",
        ));
    }
    input
        .reference
        .validate(&integration.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
    auth::throttle(
        &state,
        &format!("catalog_import:{}", identity.profile_id),
        90,
    )
    .await?;
    let patch = metadata::transport::fetch(
        &state,
        &integration,
        &input.reference,
        metadata::providers::ContentScope::General,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    library(&mut tx, id, &kind)
        .await
        .map_err(|_| ApiError(StatusCode::CONFLICT, "metadata_changed"))?;
    integration.verify_configuration(&mut tx).await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':catalog-import:' || $1,0))")
        .bind(id.to_string()).execute(&mut *tx).await?;
    let existing: Option<Uuid> = sqlx::query_scalar("SELECT item_id FROM catalog_imports WHERE library_id=$1 AND provider=$2 AND entity=$3 AND external_id=$4")
        .bind(id).bind(&patch.provider).bind(&patch.reference.entity).bind(&patch.reference.id)
        .fetch_optional(&mut *tx).await?;
    let item = existing.unwrap_or_else(Uuid::new_v4);
    let title = patch.fields["title"].as_str().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,$3,$4,lower($4)) ON CONFLICT(id) DO NOTHING")
        .bind(item).bind(id).bind(&kind).bind(title).execute(&mut *tx).await?;
    let series = if kind == "movie" {
        None
    } else {
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':television:' || $1,0))")
            .bind(id.to_string()).execute(&mut *tx).await?;
        let namespace = format!("{}:{}", patch.provider, patch.reference.entity);
        let series: Option<Uuid> = sqlx::query_scalar("SELECT series_id FROM tv_identifiers WHERE library_id=$1 AND namespace=$2 AND external_id=$3")
            .bind(id).bind(&namespace).bind(&patch.reference.id).fetch_optional(&mut *tx).await?;
        let series = series.unwrap_or_else(Uuid::new_v4);
        sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind,external_ids) VALUES($1,$2,$3,$4,lower($4),$5,$6) ON CONFLICT(id) DO NOTHING")
            .bind(series).bind(id).bind(format!("{namespace}:{}", patch.reference.id)).bind(title).bind(&kind).bind(&patch.external_ids).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO tv_identifiers(library_id,series_id,namespace,external_id) VALUES($1,$2,$3,$4) ON CONFLICT(library_id,namespace,external_id) DO NOTHING")
            .bind(id).bind(series).bind(namespace).bind(&patch.reference.id).execute(&mut *tx).await?;
        Some(series)
    };
    sqlx::query("INSERT INTO catalog_imports(item_id,library_id,provider,entity,external_id,series_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(item_id) DO NOTHING")
        .bind(item).bind(id).bind(&patch.provider).bind(&patch.reference.entity).bind(&patch.reference.id).bind(series).execute(&mut *tx).await?;
    metadata::apply_sources(&mut tx, item, vec![("provider", Some(json!({
        "fields": patch.fields,
        "external_ids": patch.external_ids,
        "provenance": {"provider": patch.provider,"entity": patch.reference.entity,"id": patch.reference.id,"locale": patch.reference.locale,"fetched_at": patch.fetched_at,"attribution": patch.attribution,"confidence": 1.0}
    })))]).await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    let target = if let Some(series) = series {
        Target {
            kind: ArtworkKind::Series,
            id: series,
        }
    } else {
        let movie = sqlx::query_scalar("SELECT movie_id FROM movie_items WHERE item_id=$1")
            .bind(item)
            .fetch_one(&mut *tx)
            .await?;
        Target {
            kind: ArtworkKind::Movie,
            id: movie,
        }
    };
    let column = if series.is_some() {
        "series_id"
    } else {
        "movie_id"
    };
    sqlx::query("UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE artwork_kind=$1 AND artwork_id=$2 AND state IN ('queued','running')")
        .bind(target.kind.value()).bind(target.id).execute(&mut *tx).await?;
    let selection = format!(
        "INSERT INTO artwork_selections({column},library_id,mode,generation) VALUES($1,$2,'local',$3) ON CONFLICT(target_kind,target_id) DO UPDATE SET generation=excluded.generation"
    );
    sqlx::query(sqlx::AssertSqlSafe(selection))
        .bind(target.id)
        .bind(id)
        .bind(Uuid::new_v4())
        .execute(&mut *tx)
        .await?;
    let operation = provider_operations::enqueue_in(
        &mut tx,
        &identity,
        &integration,
        "artwork",
        json!(input.reference),
        Some(provider_operations::Target::Artwork(target)),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(CatalogImportResult {
        item_id: item,
        target_kind: target.kind,
        target_id: target.id,
        artwork_operation_id: operation,
    }))
}
