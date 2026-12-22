use super::roots;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    requests,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Member {
    id: Uuid,
    protected: bool,
    parent_id: Option<Uuid>,
}

#[utoipa::path(
    delete,
    path = "/libraries/{id}",
    operation_id = "delete_library",
    tag = "libraries",
    summary = "Delete a library",
    description = "Removes a library and its catalogue entries from the server. The media files on disk stay. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    let members: Vec<Member> = sqlx::query_as(
        "SELECT id,protected,parent_id FROM libraries WHERE id=$1 OR parent_id=$1 ORDER BY parent_id NULLS FIRST FOR UPDATE",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let Some(target) = members.first().filter(|member| member.id == id) else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    if target.protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if target.parent_id.is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    if members.iter().any(|member| member.protected) && !identity.unlocked {
        return Err(ApiError(StatusCode::FORBIDDEN, "protected_unlock_required"));
    }
    let group: Vec<Uuid> = members.iter().map(|member| member.id).collect();
    let busy: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM acquisitions WHERE library_id=ANY($1) AND status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))
            OR EXISTS(SELECT 1 FROM automatic_acquisitions WHERE library_id=ANY($1) AND state='staged')
            OR EXISTS(SELECT 1 FROM import_journal WHERE library_id=ANY($1) AND state IN ('copying','copied'))
            OR EXISTS(SELECT 1 FROM storage_moves WHERE library_id=ANY($1) AND state IN ('copying','publishing','cleanup'))",
    )
    .bind(&group)
    .fetch_one(&mut *tx)
    .await?;
    if busy {
        return Err(ApiError(StatusCode::CONFLICT, "library_in_use"));
    }
    let affected: Vec<Uuid> = sqlx::query_scalar(
        "SELECT ri.request_id FROM request_items ri JOIN items i ON i.id=ri.item_id WHERE i.library_id=ANY($1)
         UNION SELECT request_id FROM acquisitions WHERE library_id=ANY($1)",
    )
    .bind(&group)
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query("UPDATE request_search_monitors SET automatic_library_id=NULL,automatic_folder_id=NULL,active_search_id=NULL,generation=gen_random_uuid(),updated_at=now() WHERE automatic_library_id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM automatic_acquisitions WHERE library_id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE acquisitions SET library_id=NULL,folder_id=NULL WHERE library_id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM import_journal WHERE library_id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM playback_sessions s USING media_files f JOIN items i ON i.id=f.item_id WHERE s.file_id=f.id AND i.library_id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "DELETE FROM jobs WHERE state='queued' AND payload->>'library_id'=ANY($1::uuid[]::text[])",
    )
    .bind(&group)
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM libraries WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for request in affected {
        requests::coverage::refresh_in(&mut tx, request).await?;
    }
    sqlx::query(
        "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'library_deleted',$2)",
    )
    .bind(identity.account_id)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
