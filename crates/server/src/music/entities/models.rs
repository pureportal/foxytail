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
#[serde(deny_unknown_fields)]
pub struct MusicEntityEdit {
    pub revision: i64,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub overrides: Value,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct MusicEntityRestore {
    pub revision: i64,
}

#[derive(Serialize, ToSchema)]
pub struct MusicEntityHistory {
    pub id: i64,
    pub revision: i64,
    pub previous: MusicEntityMetadata,
    pub next: MusicEntityMetadata,
    pub changed_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Serialize, ToSchema)]
pub struct MusicEntityHistoryPage {
    pub items: Vec<MusicEntityHistory>,
    pub next_cursor: Option<i64>,
}
