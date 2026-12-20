use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AccountInput {
    #[schema(max_length = 64)]
    pub name: String,
    pub adult: bool,
    #[serde(default)]
    pub admin: bool,
    #[serde(default)]
    pub child: bool,
    #[serde(default)]
    pub birth_year: Option<i16>,
    #[serde(default)]
    pub rating_offset: i16,
}

pub async fn insert_account(state: &AppState, input: AccountInput) -> ApiResult<Uuid> {
    if !super::access::valid_name(&input.name) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    let mut transaction = state.db.begin().await?;
    let account: Uuid =
        sqlx::query_scalar("INSERT INTO users(display_name) VALUES($1) RETURNING id")
            .bind(input.name.trim())
            .fetch_one(&mut *transaction)
            .await?;
    insert_member(&mut transaction, account, &input).await?;
    transaction.commit().await?;
    Ok(account)
}

fn valid_roles(admin: bool, adult: bool, child: bool) -> bool {
    (!admin || adult) && !(child && adult)
}

fn valid_age(child: bool, birth_year: Option<i16>, rating_offset: i16) -> bool {
    let current = chrono::Datelike::year(&chrono::Utc::now());
    match birth_year {
        Some(year) => {
            child
                && (1900..=current).contains(&i32::from(year))
                && (-4..=4).contains(&rating_offset)
        }
        None => !child && rating_offset == 0,
    }
}

pub(crate) async fn insert_member(
    connection: &mut PgConnection,
    account: Uuid,
    input: &AccountInput,
) -> ApiResult<()> {
    if !super::access::valid_name(&input.name)
        || !valid_roles(input.admin, input.adult, input.child)
        || !valid_age(input.child, input.birth_year, input.rating_offset)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    sqlx::query(
        "INSERT INTO accounts(id,admin,adult,child,birth_year,rating_offset) VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(account)
    .bind(input.admin)
    .bind(input.adult)
    .bind(input.child)
    .bind(input.birth_year)
    .bind(input.rating_offset)
    .execute(&mut *connection)
    .await?;
    sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,$3)")
        .bind(Uuid::new_v4())
        .bind(account)
        .bind(input.name.trim())
        .execute(&mut *connection)
        .await?;
    sqlx::query("INSERT INTO shared_device_viewers(session_id,account_id) SELECT id,$1 FROM sessions WHERE shared AND NOT revoked AND expires_at>now()")
        .bind(account)
        .execute(connection)
        .await?;
    Ok(())
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AccountUpdate {
    #[serde(default)]
    #[schema(max_length = 64)]
    name: Option<String>,
    #[serde(default)]
    admin: Option<bool>,
    #[serde(default)]
    adult: Option<bool>,
    #[serde(default)]
    child: Option<bool>,
    #[serde(default)]
    birth_year: Option<i16>,
    #[serde(default)]
    rating_offset: Option<i16>,
}

#[utoipa::path(
    patch,
    path = "/accounts/{id}",
    operation_id = "update_account",
    tag = "accounts",
    summary = "Change an account",
    description = "Changes an account's name, role or limits.",
    params(("id" = Uuid, Path)),
    request_body = AccountUpdate,
    responses((status = 200, description = "OK", body = crate::api::models::Account)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Account roles are changed by a person in the app"})))
)]
pub async fn update_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<AccountUpdate>,
) -> ApiResult<Json<crate::api::models::Account>> {
    let identity = super::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input
        .name
        .as_deref()
        .is_some_and(|name| !super::access::valid_name(name))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    let mut tx = state.db.begin().await?;
    let current: Option<(bool, bool, bool, Option<i16>, i16)> = sqlx::query_as(
        "SELECT admin,adult,child,birth_year,rating_offset FROM accounts WHERE id=$1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let (was_admin, adult, was_child, birth_year, rating_offset) =
        current.ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))?;
    let admin = input.admin.unwrap_or(was_admin);
    let adult = input.adult.unwrap_or(adult);
    let child = input.child.unwrap_or(was_child);
    let (birth_year, rating_offset) = if child {
        (
            input.birth_year.or(birth_year),
            input.rating_offset.unwrap_or(rating_offset),
        )
    } else {
        (None, 0)
    };
    if !valid_roles(admin, adult, child) || !valid_age(child, birth_year, rating_offset) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    if id == identity.account_id && !admin {
        return Err(ApiError(StatusCode::CONFLICT, "own_administration"));
    }
    sqlx::query(
        "UPDATE accounts SET admin=$2,adult=$3,child=$4,birth_year=$5,rating_offset=$6 WHERE id=$1",
    )
    .bind(id)
    .bind(admin)
    .bind(adult)
    .bind(child)
    .bind(birth_year)
    .bind(rating_offset)
    .execute(&mut *tx)
    .await?;
    if let Some(name) = input.name {
        sqlx::query("UPDATE profiles SET name=$2 WHERE account_id=$1")
            .bind(id)
            .bind(name.trim())
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE users SET display_name=$2,updated_at=now() WHERE id=$1")
            .bind(id)
            .bind(name.trim())
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    if admin != was_admin {
        state
            .auth
            .revoke_user_sessions(id, "role_changed")
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "session_revocation_failed",
                )
            })?;
    }
    super::account_list(&state.db, Some(id))
        .await?
        .into_iter()
        .next()
        .map(Json)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))
}

#[utoipa::path(
    delete,
    path = "/accounts/{id}",
    operation_id = "delete_account",
    tag = "accounts",
    summary = "Delete an account",
    description = "Removes an account and its profile from the household.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Accounts are removed by a person in the app"})))
)]
pub async fn delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = super::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if id == identity.account_id {
        return Err(ApiError(StatusCode::CONFLICT, "own_account"));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query_scalar::<_, Uuid>("SELECT id FROM accounts WHERE id=$1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))?;
    release(&mut tx, id, identity.profile_id, identity.adult).await?;
    sqlx::query("DELETE FROM users WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'account_deleted',$2)",
    )
    .bind(identity.account_id)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn release(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    heir: Uuid,
    heir_adult: bool,
) -> ApiResult<()> {
    let profiles: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1 FOR UPDATE")
            .bind(id)
            .fetch_all(&mut **tx)
            .await?;
    let (submitting, private): (bool, bool) = sqlx::query_as(
        "SELECT EXISTS(SELECT 1 FROM download_submissions WHERE profile_id=ANY($1)),EXISTS(SELECT 1 FROM requests WHERE profile_id=ANY($1) AND protected)",
    )
    .bind(&profiles)
    .fetch_one(&mut **tx)
    .await?;
    if submitting {
        return Err(ApiError(StatusCode::CONFLICT, "account_in_use"));
    }
    if private && !heir_adult {
        return Err(ApiError(StatusCode::FORBIDDEN, "adult_account_required"));
    }
    let duplicates: Vec<(Uuid, bool)> = sqlx::query_as(
        "SELECT r.id,EXISTS(SELECT 1 FROM acquisitions a WHERE a.request_id=r.id AND a.status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))
         FROM requests r WHERE r.profile_id=ANY($1) AND r.external_id IS NOT NULL AND r.status NOT IN ('cancelled','rejected')
           AND EXISTS(SELECT 1 FROM requests mine WHERE mine.profile_id=$2 AND mine.kind=r.kind AND mine.provider=r.provider AND mine.external_id=r.external_id AND mine.scope=r.scope AND mine.status NOT IN ('cancelled','rejected'))",
    )
    .bind(&profiles)
    .bind(heir)
    .fetch_all(&mut **tx)
    .await?;
    if duplicates.iter().any(|(_, active)| *active) {
        return Err(ApiError(StatusCode::CONFLICT, "account_in_use"));
    }
    for (request, _) in duplicates {
        crate::requests::record_change(tx, request, "cancelled", None).await?;
    }
    sqlx::query("INSERT INTO request_interests(request_id,profile_id) SELECT id,$2 FROM requests WHERE profile_id=ANY($1) ON CONFLICT DO NOTHING")
        .bind(&profiles)
        .bind(heir)
        .execute(&mut **tx)
        .await?;
    for table in [
        "requests",
        "release_searches",
        "request_search_monitors",
        "automatic_acquisitions",
    ] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {table} SET profile_id=$2 WHERE profile_id=ANY($1)"
        )))
        .bind(&profiles)
        .bind(heir)
        .execute(&mut **tx)
        .await?;
    }
    for table in [
        "provider_operations",
        "playback_sessions",
        "events",
        "playlists",
        "music_queues",
    ] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DELETE FROM {table} WHERE profile_id=ANY($1)"
        )))
        .bind(&profiles)
        .execute(&mut **tx)
        .await?;
    }
    sqlx::query("DELETE FROM pairing WHERE account_id=$1 OR profile_id=ANY($2)")
        .bind(id)
        .bind(&profiles)
        .execute(&mut **tx)
        .await?;
    sqlx::query("UPDATE audit_events SET account_id=NULL WHERE account_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    sqlx::query("UPDATE sessions s SET account_id=next.account_id,profile_id=next.profile_id,locked=true,unlocked_until=NULL,settings_until=NULL FROM (SELECT DISTINCT ON (v.session_id) v.session_id,v.account_id,p.id profile_id FROM shared_device_viewers v JOIN profiles p ON p.account_id=v.account_id WHERE v.account_id<>$1 ORDER BY v.session_id,v.account_id) next WHERE s.id=next.session_id AND s.shared AND s.account_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

#[utoipa::path(
    delete,
    path = "/accounts/{id}/pin",
    operation_id = "delete_account_pin",
    tag = "accounts",
    summary = "Remove an account's PIN",
    description = "Removes the protected-content PIN of an account.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "PINs are managed by a person in the app"})))
)]
pub async fn clear_pin(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    super::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let mut tx = state.db.begin().await?;
    let changed = sqlx::query("UPDATE accounts SET pin_hash=NULL WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "account_not_found"));
    }
    sqlx::query("UPDATE sessions SET unlocked_until=NULL,settings_until=NULL WHERE account_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
