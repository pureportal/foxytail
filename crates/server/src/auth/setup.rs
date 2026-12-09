use crate::{AppState, error::ApiResult};
use axum::{Json, extract::State};
use serde::Serialize;

#[derive(Serialize, utoipa::ToSchema)]
pub struct SetupStatus {
    pub required: bool,
}

#[utoipa::path(get, path = "/api/v1/setup", operation_id = "setup_status", tag = "auth", responses((status = 200, body = SetupStatus), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn status(State(state): State<AppState>) -> ApiResult<Json<SetupStatus>> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users)")
        .fetch_one(&state.db)
        .await?;
    Ok(Json(SetupStatus { required: !exists }))
}

pub async fn announce(state: &AppState) -> anyhow::Result<()> {
    if let Some(token) = state.auth.issue_setup_token().await? {
        let origin = state
            .config
            .public_url
            .as_ref()
            .map(|url| url.origin().ascii_serialization())
            .unwrap_or_default();
        tracing::warn!(
            setup_token = %token,
            "No account exists yet. Open {origin}/setup and enter this setup token to create the owner account; it is valid for 24 hours"
        );
    }
    Ok(())
}
