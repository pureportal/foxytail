use crate::{
    auth::Identity,
    error::{ApiError, ApiResult},
    security,
};
use axum::http::StatusCode;
use serde_json::Value;
use uuid::Uuid;

pub(super) struct Request {
    pub status: String,
    pub kind: String,
    pub protected: bool,
    pub fingerprint: String,
    owner: Uuid,
}

impl Request {
    pub fn authorize(&self, identity: &Identity) -> ApiResult<()> {
        identity.require_admin()?;
        if self.protected && (!identity.unlocked || self.owner != identity.profile_id) {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
        Ok(())
    }
}

pub(super) async fn read(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<Request> {
    let (status,kind,protected,owner,snapshot):(String,String,bool,Uuid,Value)=sqlx::query_as("SELECT status,kind,protected,profile_id,jsonb_build_array(title,kind,protected,scope,source_metadata) FROM requests WHERE id=$1 FOR UPDATE")
        .bind(id).fetch_one(connection).await?;
    Ok(Request {
        status,
        kind,
        protected,
        owner,
        fingerprint: security::digest(&snapshot.to_string()),
    })
}
