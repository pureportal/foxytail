use crate::{
    auth::Identity,
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
    requests::scope::RequestScope,
    security,
};
use axum::http::StatusCode;
use serde_json::json;
use uuid::Uuid;

pub(crate) struct Snapshot {
    pub title: String,
    pub kind: String,
    pub protected: bool,
    pub owner: Uuid,
    pub scope: RequestScope,
    pub source: Option<Patch>,
}

impl Snapshot {
    pub fn fingerprint(&self) -> String {
        security::digest(&json!([self.title, self.kind, self.scope, self.source]).to_string())
    }

    pub fn authorize(&self, identity: &Identity) -> ApiResult<()> {
        identity.require_admin()?;
        identity.require_private_access(self.protected, self.owner)
    }
}

pub(crate) async fn read(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<Snapshot> {
    let row: Option<(String, String, String, bool, Uuid, serde_json::Value, serde_json::Value)> =
        sqlx::query_as("SELECT title,kind,status,protected,profile_id,scope,coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1 FOR UPDATE")
            .bind(id).fetch_optional(connection).await?;
    let Some((title, kind, status, protected, owner, scope, source)) = row else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    if status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    Ok(Snapshot {
        title,
        kind,
        protected,
        owner,
        scope: serde_json::from_value(scope)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_scope"))?,
        source: serde_json::from_value(source)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?,
    })
}
