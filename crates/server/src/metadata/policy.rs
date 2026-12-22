use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    jobs,
};
use anyhow::{Result, ensure};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(
    Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, utoipa::ToSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    File,
    Provider,
    Tags,
    Nfo,
    User,
}

impl Source {
    pub fn name(self) -> &'static str {
        match self {
            Self::File => "file",
            Self::Provider => "provider",
            Self::Tags => "tags",
            Self::Nfo => "nfo",
            Self::User => "user",
        }
    }
}

fn field_sources() -> utoipa::openapi::Object {
    use utoipa::openapi::schema::{AdditionalProperties, ArrayBuilder, ObjectBuilder};
    ObjectBuilder::new()
        .additional_properties(Some(AdditionalProperties::RefOr(
            ArrayBuilder::new()
                .items(utoipa::openapi::Ref::from_schema_name("Source"))
                .max_items(Some(5))
                .into(),
        )))
        .max_properties(Some(64))
        .build()
}

#[derive(Clone, Debug, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Policy {
    #[schema(max_items = 5)]
    pub order: Vec<Source>,
    #[schema(schema_with = field_sources)]
    pub fields: BTreeMap<String, Vec<Source>>,
}

impl Default for Policy {
    fn default() -> Self {
        Self {
            order: vec![
                Source::File,
                Source::Provider,
                Source::Tags,
                Source::Nfo,
                Source::User,
            ],
            fields: BTreeMap::new(),
        }
    }
}

fn validate_order(order: &[Source]) -> Result<()> {
    ensure!(
        order.len() == 5
            && order.first() == Some(&Source::File)
            && order.last() == Some(&Source::User),
        "Invalid source order"
    );
    let mut unique = order.to_vec();
    unique.sort();
    unique.dedup();
    ensure!(unique.len() == 5, "Duplicate source");
    Ok(())
}

impl Policy {
    pub fn validate(&self) -> Result<()> {
        validate_order(&self.order)?;
        ensure!(self.fields.len() <= 64, "Too many field rules");
        for (field, order) in &self.fields {
            ensure!(
                !field.is_empty()
                    && field.len() <= 64
                    && field
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'_'),
                "Invalid metadata field"
            );
            validate_order(order)?;
        }
        Ok(())
    }

    pub fn priority(&self, field: &str, source: &str) -> usize {
        self.fields
            .get(field)
            .unwrap_or(&self.order)
            .iter()
            .position(|s| s.name() == source)
            .unwrap_or(0)
    }
}

pub(super) async fn load(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    item: Uuid,
) -> Result<Policy> {
    let value: Value = sqlx::query_scalar(
        "SELECT l.metadata_policy FROM libraries l JOIN items i ON i.library_id=l.id WHERE i.id=$1",
    )
    .bind(item)
    .fetch_one(&mut **tx)
    .await?;
    let policy: Policy = serde_json::from_value(value)?;
    policy.validate()?;
    Ok(policy)
}

async fn authorized(state: &AppState, identity: &auth::Identity, id: Uuid) -> ApiResult<Policy> {
    identity.require_admin()?;
    let query = format!(
        "SELECT metadata_policy FROM libraries l WHERE {} AND l.id=$4",
        catalog::ACCESS
    );
    let value: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    serde_json::from_value(value.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_metadata_policy"))
}

#[utoipa::path(
    get,
    path = "/libraries/{id}/metadata-policy",
    operation_id = "get_metadata_policy",
    tag = "metadata",
    summary = "Get a library's metadata sources",
    description = "Returns which providers a library takes each metadata field from, in order.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = Policy)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Policy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    Ok(Json(authorized(&state, &identity, id).await?))
}

#[utoipa::path(
    put,
    path = "/libraries/{id}/metadata-policy",
    operation_id = "update_metadata_policy",
    tag = "metadata",
    summary = "Change a library's metadata sources",
    description = "Sets which providers a library takes each metadata field from, in order. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    request_body = Policy,
    responses((status = 200, description = "OK", body = Policy)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(policy): Json<Policy>,
) -> ApiResult<Json<Policy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    authorized(&state, &identity, id).await?;
    policy
        .validate()
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_metadata_policy"))?;
    let mut tx = state.db.begin().await?;
    let changed: Vec<Uuid> = sqlx::query_scalar(
        "UPDATE libraries SET metadata_policy=$2 WHERE (id=$1 OR parent_id=$1) AND metadata_policy<>$2 RETURNING id",
    )
    .bind(id)
    .bind(json!(policy))
    .fetch_all(&mut *tx)
    .await?;
    for library in changed {
        jobs::enqueue_in(
            &mut tx,
            "metadata_merge",
            json!({"library_id":library}),
            format!("metadata_merge:{library}"),
        )
        .await?;
    }
    tx.commit().await?;
    inspect(State(state), headers, Path(id)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn policy_requires_all_sources_and_keeps_edits_last() {
        let mut policy = Policy::default();
        assert!(policy.validate().is_ok());
        policy.order.swap(1, 3);
        assert!(policy.validate().is_ok());
        policy.fields.insert(
            "title".into(),
            vec![
                Source::File,
                Source::Tags,
                Source::Nfo,
                Source::Provider,
                Source::User,
            ],
        );
        assert_eq!(policy.priority("title", "provider"), 3);
        assert_eq!(policy.priority("album", "provider"), 3);
        policy.order.swap(0, 1);
        assert!(policy.validate().is_err());
        policy.order = vec![
            Source::File,
            Source::Provider,
            Source::Provider,
            Source::Nfo,
            Source::User,
        ];
        assert!(policy.validate().is_err());
    }
}
