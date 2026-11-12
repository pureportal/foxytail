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
    pub names: Vec<String>,
}

impl Snapshot {
    pub fn fingerprint(&self) -> String {
        security::digest(
            &json!([self.title, self.kind, self.scope, self.source, self.names]).to_string(),
        )
    }

    pub fn authorize(&self, identity: &Identity) -> ApiResult<()> {
        identity.require_admin()?;
        identity.require_private_access(self.protected, self.owner)
    }
}

type SnapshotRow = (
    String,
    String,
    String,
    bool,
    Uuid,
    serde_json::Value,
    serde_json::Value,
    Vec<String>,
);

fn names_with_editions(names: Vec<String>, source: &serde_json::Value) -> Vec<String> {
    let mut all: Vec<String> = source["fields"]["edition_titles"]
        .as_object()
        .into_iter()
        .flat_map(|titles| titles.values().filter_map(serde_json::Value::as_str))
        .map(str::to_owned)
        .collect();
    for name in names {
        if !all.contains(&name) {
            all.push(name);
        }
    }
    all
}

pub(crate) async fn read(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<Snapshot> {
    let row: Option<SnapshotRow> =
        sqlx::query_as("SELECT title,kind,status,protected,profile_id,scope,coalesce(source_metadata,'null'::jsonb),search_names FROM requests WHERE id=$1 FOR UPDATE")
            .bind(id).fetch_optional(connection).await?;
    let Some((title, kind, status, protected, owner, scope, source, names)) = row else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    if status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    let names = names_with_editions(names, &source);
    Ok(Snapshot {
        title,
        kind,
        protected,
        owner,
        scope: serde_json::from_value(scope)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_scope"))?,
        source: serde_json::from_value::<Option<Patch>>(source)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?
            .map(|mut source| {
                for name in &names {
                    if !source.aliases.contains(name) {
                        source.aliases.push(name.clone());
                    }
                }
                source
            }),
        names,
    })
}
