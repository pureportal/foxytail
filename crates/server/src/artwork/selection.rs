use super::{access, models::*};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    integrations, jobs,
    metadata::providers::Reference,
    provider_operations,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct SelectionRecord {
    mode: String,
    integration_id: Option<Uuid>,
    reference: Option<Value>,
    scan: Option<Value>,
}

pub(crate) async fn content_kind(
    connection: &mut sqlx::PgConnection,
    target: Target,
) -> sqlx::Result<String> {
    match target.kind {
        ArtworkKind::Item => {
            sqlx::query_scalar("SELECT kind FROM items WHERE id=$1")
                .bind(target.id)
                .fetch_one(connection)
                .await
        }
        ArtworkKind::Series => {
            sqlx::query_scalar("SELECT kind FROM tv_series WHERE id=$1")
                .bind(target.id)
                .fetch_one(connection)
                .await
        }
        ArtworkKind::Movie => Ok("movie".into()),
        ArtworkKind::Release | ArtworkKind::Artist => Ok("music".into()),
    }
}

pub(crate) fn entities(provider: &str, target: ArtworkKind, kind: &str) -> &'static [&'static str] {
    match (provider, target, kind) {
        ("tmdb", ArtworkKind::Movie, _) | ("tmdb", ArtworkKind::Item, "movie") => &["movie"],
        ("tmdb", ArtworkKind::Series, _) | ("tmdb", ArtworkKind::Item, "series" | "anime") => {
            &["tv"]
        }
        ("anilist", ArtworkKind::Series | ArtworkKind::Item, "anime") => &["media"],
        ("musicbrainz", ArtworkKind::Release, _) | ("musicbrainz", ArtworkKind::Item, "music") => {
            &["release", "release-group"]
        }
        _ => &[],
    }
}

pub(crate) async fn authorize_remote(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    target: Target,
    provider: &str,
    reference: &Reference,
) -> ApiResult<Uuid> {
    identity.require_admin()?;
    let library = access::authorize(connection, identity, target).await?;
    let protected: bool =
        sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1 FOR SHARE")
            .bind(library)
            .fetch_one(&mut *connection)
            .await?;
    if protected {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
    let kind = content_kind(&mut *connection, target).await?;
    if !entities(provider, target.kind, &kind).contains(&reference.entity.as_str())
        || reference.validate(provider).is_err()
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_entity_mismatch",
        ));
    }
    Ok(library)
}

pub(crate) async fn generation(
    connection: &mut sqlx::PgConnection,
    target: Target,
) -> ApiResult<String> {
    Ok(sqlx::query_scalar::<_, Uuid>(
        "SELECT generation FROM artwork_selections WHERE target_kind=$1 AND target_id=$2",
    )
    .bind(target.kind.value())
    .bind(target.id)
    .fetch_one(connection)
    .await?
    .to_string())
}

pub(crate) async fn visible_operation(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    target: Target,
) -> ApiResult<Uuid> {
    identity.require_admin()?;
    let library = access::authorize(connection, identity, target).await?;
    let protected: bool = sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1")
        .bind(library)
        .fetch_one(connection)
        .await?;
    if protected {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    Ok(library)
}

async fn suggestions(
    connection: &mut sqlx::PgConnection,
    target: Target,
) -> ApiResult<Vec<Reference>> {
    let rows: Vec<(String,String)> = match target.kind {
        ArtworkKind::Movie => sqlx::query_as("SELECT namespace,external_id FROM movie_identifiers WHERE movie_id=$1").bind(target.id).fetch_all(connection).await?,
        ArtworkKind::Series => sqlx::query_as("SELECT namespace,external_id FROM tv_identifiers WHERE series_id=$1").bind(target.id).fetch_all(connection).await?,
        ArtworkKind::Release => sqlx::query_as("SELECT 'musicbrainz:release',external_id::text FROM music_releases WHERE id=$1 AND external_id IS NOT NULL UNION ALL SELECT 'musicbrainz:release-group',g.external_id::text FROM music_releases r JOIN music_release_groups g ON g.id=r.group_id WHERE r.id=$1 AND g.external_id IS NOT NULL").bind(target.id).fetch_all(connection).await?,
        ArtworkKind::Item => {
            let ids: Value = sqlx::query_scalar("SELECT external_ids FROM items WHERE id=$1").bind(target.id).fetch_one(connection).await?;
            ids.as_object().into_iter().flatten().filter_map(|(namespace,value)| value["id"].as_str().map(|id|(namespace.clone(),id.to_owned()))).collect()
        }
        ArtworkKind::Artist => vec![],
    };
    Ok(rows
        .into_iter()
        .filter_map(|(namespace, id)| {
            let (provider, entity) = namespace.split_once(':')?;
            let entity = if provider == "anilist" && entity == "anime" {
                "media"
            } else {
                entity
            };
            let reference = Reference {
                entity: entity.into(),
                id,
                locale: "en".into(),
            };
            reference.validate(provider).ok()?;
            Some(reference)
        })
        .collect())
}

#[utoipa::path(get,path="/api/v1/artwork/{kind}/{id}/selection",operation_id="artwork_selection",tag="metadata",params(("kind"=ArtworkKind,Path),("id"=Uuid,Path)),responses((status=200,body=ArtworkSelection),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id)): Path<(ArtworkKind, Uuid)>,
) -> ApiResult<Json<ArtworkSelection>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let target = Target { kind, id };
    let mut connection = state.db.acquire().await?;
    let library = access::authorize(&mut connection, &identity, target).await?;
    let protected: bool = sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1")
        .bind(library)
        .fetch_one(&mut *connection)
        .await?;
    let effective_kind = content_kind(&mut connection, target).await?;
    let row: Option<SelectionRecord>=sqlx::query_as("SELECT s.mode,s.integration_id,s.reference,(SELECT jsonb_build_object('id',j.id,'kind',j.kind,'state',j.state,'attempts',j.attempts,'error_code',j.error_code) FROM jobs j WHERE j.id=s.scan_job_id) AS scan FROM artwork_selections s WHERE s.target_kind=$1 AND s.target_id=$2").bind(kind.value()).bind(id).fetch_optional(&mut *connection).await?;
    let SelectionRecord {
        mode,
        integration_id,
        reference,
        scan,
    } = row.unwrap_or(SelectionRecord {
        mode: "local".into(),
        integration_id: None,
        reference: None,
        scan: None,
    });
    let references = suggestions(&mut connection, target).await?;
    let integrations: Vec<(Uuid, String, String)> = if protected {
        vec![]
    } else {
        sqlx::query_as("SELECT id,name,kind FROM integrations WHERE enabled AND kind IN ('tmdb','anilist','musicbrainz') ORDER BY name,id").fetch_all(&mut *connection).await?
    };
    let providers=integrations.into_iter().filter_map(|(integration_id,name,provider)|{
        let supported=entities(&provider,kind,&effective_kind);
        (!supported.is_empty()).then(||json!({"integration_id":integration_id,"name":name,"provider":provider,"entities":supported,"references":references.iter().filter(|reference|supported.contains(&reference.entity.as_str())&&reference.validate(&provider).is_ok()).collect::<Vec<_>>()}))
    }).collect::<Vec<_>>();
    let artwork:Option<Value>=sqlx::query_scalar("SELECT jsonb_build_object('kind',a.target_kind,'id',a.target_id,'fingerprint',a.fingerprint,'backdrop_fingerprint',a.backdrop_fingerprint) FROM artwork_links a JOIN artwork_blobs b USING(library_id,fingerprint) WHERE a.target_kind=$1 AND a.target_id=$2 AND b.ready AND (a.credit IS NULL OR NOT $3)").bind(kind.value()).bind(id).bind(protected).fetch_optional(&mut *connection).await?;
    let refreshed_at: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
        "SELECT refreshed_at FROM artwork_links WHERE target_kind=$1 AND target_id=$2",
    )
    .bind(kind.value())
    .bind(id)
    .fetch_optional(&mut *connection)
    .await?;
    let refreshes = mode == "provider" && super::refresh::interval_days(&state).await? > 0;
    let pending:Option<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',id,'operation',operation,'state',state,'result',result,'error_code',error_code,'expires_at',expires_at) FROM provider_operations WHERE artwork_kind=$1 AND artwork_id=$2 AND profile_id=$3 AND session_id=$4 AND NOT $5 AND state IN ('queued','running') AND expires_at>now() ORDER BY created_at DESC,id DESC LIMIT 1").bind(kind.value()).bind(id).bind(identity.profile_id).bind(identity.session_id).bind(protected).fetch_optional(&mut *connection).await?;
    crate::api::response(
        json!({"mode":mode,"integration_id":integration_id,"reference":reference,"providers":providers,"artwork":artwork,"refreshed_at":refreshed_at,"refreshes":refreshes,"scan":scan,"pending":pending}),
    )
}

#[utoipa::path(put,path="/api/v1/artwork/{kind}/{id}/selection",operation_id="artwork_select",tag="metadata",params(("kind"=ArtworkKind,Path),("id"=Uuid,Path)),request_body=ArtworkSelectionInput,responses((status=200,body=ArtworkSelectionChanged),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn select(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id)): Path<(ArtworkKind, Uuid)>,
    Json(input): Json<ArtworkSelectionInput>,
) -> ApiResult<Json<ArtworkSelectionChanged>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let target = Target { kind, id };
    let integration = if let ArtworkSelectionInput::Provider { integration_id, .. } = &input {
        Some(integrations::get(&state, *integration_id).await?)
    } else {
        None
    };
    auth::throttle(
        &state,
        &format!("artwork_selection:{}", identity.profile_id),
        30,
    )
    .await?;
    provider_operations::purge_expired(&state.db).await?;
    let mut tx = state.db.begin().await?;
    let library = access::authorize(&mut tx, &identity, target).await?;
    sqlx::query("UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE artwork_kind=$1 AND artwork_id=$2 AND state IN ('queued','running')").bind(kind.value()).bind(id).execute(&mut *tx).await?;
    sqlx::query_scalar::<_, bool>("SELECT protected FROM libraries WHERE id=$1 FOR SHARE")
        .bind(library)
        .fetch_one(&mut *tx)
        .await?;
    let (_, _, column) = kind.relation();
    let sql = format!(
        "INSERT INTO artwork_selections({column},library_id,mode,generation) VALUES($1,$2,'local',$3) ON CONFLICT(target_kind,target_id) DO UPDATE SET generation=excluded.generation"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(library)
        .bind(Uuid::new_v4())
        .execute(&mut *tx)
        .await?;
    let operation_id = match input {
        ArtworkSelectionInput::Provider { reference, .. } => {
            let integration = integration
                .as_ref()
                .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_integration"))?;
            authorize_remote(&mut tx, &identity, target, &integration.kind, &reference).await?;
            Some(
                provider_operations::enqueue_in(
                    &mut tx,
                    &identity,
                    integration,
                    "artwork",
                    json!(reference),
                    Some(provider_operations::Target::Artwork(target)),
                )
                .await?,
            )
        }
        local => {
            let mode = if matches!(local, ArtworkSelectionInput::None) {
                "none"
            } else {
                "local"
            };
            sqlx::query("DELETE FROM artwork_links WHERE target_kind=$1 AND target_id=$2")
                .bind(kind.value())
                .bind(id)
                .execute(&mut *tx)
                .await?;
            let scan = if mode == "local" {
                Some(
                    jobs::enqueue_in(
                        &mut tx,
                        "scan",
                        json!({"library_id":library}),
                        format!("scan:{library}"),
                    )
                    .await?,
                )
            } else {
                jobs::enqueue_in(
                    &mut tx,
                    "artwork_maintenance",
                    json!({}),
                    "artwork:maintenance".into(),
                )
                .await?;
                None
            };
            sqlx::query("UPDATE artwork_selections SET mode=$3,integration_id=NULL,reference=NULL,configuration_signature=NULL,scan_job_id=$4 WHERE target_kind=$1 AND target_id=$2").bind(kind.value()).bind(id).bind(mode).bind(scan).execute(&mut *tx).await?;
            None
        }
    };
    tx.commit().await?;
    Ok(Json(ArtworkSelectionChanged { operation_id }))
}
