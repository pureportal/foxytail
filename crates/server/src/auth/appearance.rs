use super::authenticate;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const THEME_LIMIT: usize = 16 * 1024;
const THEME_VERSION: u64 = 2;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Appearance {
    #[schema(value_type = Option<Object>)]
    pub theme: Option<Value>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AppearanceInput {
    #[schema(value_type = Object)]
    pub theme: Value,
}

fn acceptable(theme: &Value) -> bool {
    theme.is_object()
        && theme["version"].as_u64() == Some(THEME_VERSION)
        && theme.to_string().len() <= THEME_LIMIT
}

#[utoipa::path(
    get,
    path = "/settings/appearance",
    operation_id = "get_appearance",
    tag = "settings",
    summary = "Get the caller's appearance",
    description = "Returns the caller's theme and accent colour.",
    responses((status = 200, description = "OK", body = Appearance)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Appearance>> {
    let identity = authenticate(&state, &headers).await?;
    let theme = sqlx::query_scalar("SELECT theme FROM profile_appearance WHERE profile_id=$1")
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?;
    Ok(Json(Appearance { theme }))
}

#[utoipa::path(
    put,
    path = "/settings/appearance",
    operation_id = "update_appearance",
    tag = "settings",
    summary = "Change the caller's appearance",
    description = "Sets the caller's theme and accent colour.",
    request_body = AppearanceInput,
    responses((status = 200, description = "OK", body = Appearance)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["theme", "dark mode", "colour"]})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AppearanceInput>,
) -> ApiResult<Json<Appearance>> {
    let identity = authenticate(&state, &headers).await?;
    if !acceptable(&input.theme) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_appearance"));
    }
    sqlx::query("INSERT INTO profile_appearance(profile_id,theme) VALUES($1,$2) ON CONFLICT(profile_id) DO UPDATE SET theme=excluded.theme,updated_at=now()")
        .bind(identity.profile_id)
        .bind(&input.theme)
        .execute(&state.db)
        .await?;
    inspect(State(state), headers).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_current_theme_objects_within_the_size_limit_are_stored() {
        assert!(acceptable(&json!({"version":2,"name":"Ember"})));
        assert!(!acceptable(&json!({"version":1,"name":"Ember"})));
        assert!(!acceptable(&json!([{"version":2}])));
        assert!(!acceptable(&json!("theme")));
        assert!(!acceptable(
            &json!({"version":2,"name":"x".repeat(THEME_LIMIT)})
        ));
    }
}
