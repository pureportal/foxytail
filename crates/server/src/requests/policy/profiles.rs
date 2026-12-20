use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestPolicyProfile {
    pub id: Uuid,
    pub name: String,
    pub account_name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestPolicyProfilePage {
    pub items: Vec<RequestPolicyProfile>,
    pub next_cursor: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ProfileQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    query: String,
    #[param(max_length = 500)]
    cursor: Option<String>,
    #[param(minimum = 1, maximum = 100)]
    limit: Option<u32>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Continuation {
    scope: String,
    account: String,
    name: String,
    id: Uuid,
}

#[utoipa::path(
    get,
    path = "/profiles",
    operation_id = "list_profiles",
    tag = "profiles",
    summary = "List profiles",
    description = "Lists the household's profiles with their account names, for example to pick one whose request policy to change. `query` matches profile and account names. Administrators only.",
    params(ProfileQuery),
    responses((status = 200, description = "OK", body = RequestPolicyProfilePage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["people", "users", "family members"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ProfileQuery>,
) -> ApiResult<Json<RequestPolicyProfilePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let limit = input.limit.unwrap_or(crate::api::DEFAULT_LIMIT);
    if input.query.chars().count() > 200
        || input.query.chars().any(char::is_control)
        || !(1..=100).contains(&limit)
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_request_policy_query",
        ));
    }
    let mut transaction = state.db.begin().await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
    {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    current.require_admin()?;
    let scope = security::digest(
        &json!([
            "request_policy_profiles",
            state.server_id,
            current.session_id,
            current.profile_id,
            current.permissions_version,
            input.query
        ])
        .to_string(),
    );
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_cursor");
    let anchor = input
        .cursor
        .as_ref()
        .map(|cursor| {
            if cursor.len() > 2048 {
                return Err(invalid());
            }
            let clear =
                security::decrypt(cursor, &state.config.master_key).map_err(|_| invalid())?;
            let value: Continuation = serde_json::from_str(&clear).map_err(|_| invalid())?;
            if value.scope != scope {
                return Err(invalid());
            }
            Ok(value)
        })
        .transpose()?;
    let mut pattern = String::from("%");
    for character in input.query.chars() {
        if matches!(character, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(character);
    }
    pattern.push('%');
    let mut rows:Vec<(String,String,Uuid,String,String)> = sqlx::query_as("SELECT lower(n.account_name),lower(p.name),p.id,n.account_name,p.name FROM profiles p JOIN users u ON u.id=p.account_id CROSS JOIN LATERAL (SELECT COALESCE(u.email,p.name) account_name) n WHERE ($1='' OR n.account_name ILIKE $2 OR p.name ILIKE $2) AND ($5::uuid IS NULL OR (lower(n.account_name),lower(p.name),p.id)>($3,$4,$5)) ORDER BY lower(n.account_name),lower(p.name),p.id LIMIT $6")
        .bind(&input.query).bind(pattern).bind(anchor.as_ref().map(|value|&value.account)).bind(anchor.as_ref().map(|value|&value.name)).bind(anchor.as_ref().map(|value|value.id)).bind(i64::from(limit)+1).fetch_all(&mut *transaction).await?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next_cursor = rows
        .last()
        .filter(|_| more)
        .map(|(account, name, id, _, _)| {
            let clear = serde_json::to_string(&Continuation {
                scope,
                account: account.clone(),
                name: name.clone(),
                id: *id,
            })
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "request_policy_profile_page_failed",
                )
            })?;
            security::encrypt(&clear, &state.config.master_key).map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "request_policy_profile_page_failed",
                )
            })
        })
        .transpose()?;
    transaction.commit().await?;
    Ok(Json(RequestPolicyProfilePage {
        items: rows
            .into_iter()
            .map(|(_, _, id, account_name, name)| RequestPolicyProfile {
                id,
                name,
                account_name,
            })
            .collect(),
        next_cursor,
    }))
}
