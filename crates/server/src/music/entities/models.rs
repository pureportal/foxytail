use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum MusicEntityKind {
    Artist,
    Release,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicEntityMetadata {
    pub id: Uuid,
    pub kind: MusicEntityKind,
    pub revision: i64,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub source_fields: Value,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub overrides: Value,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub fields: Value,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct MusicEntityEdit {
    pub revision: i64,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub overrides: Value,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct MusicEntityRestore {
    pub history_id: i64,
    pub revision: i64,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicEntityHistory {
    pub id: i64,
    pub revision: i64,
    pub previous: MusicEntityMetadata,
    pub next: MusicEntityMetadata,
    pub changed_at: chrono::DateTime<chrono::Utc>,
}

#[derive(serde::Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct EntityKindQuery {
    pub kind: MusicEntityKind,
}
