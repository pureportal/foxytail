use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(
    tag = "type",
    content = "id",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum CollectionTarget {
    Item(Uuid),
    Series(Uuid),
    Release(Uuid),
    Movie(Uuid),
}
impl CollectionTarget {
    pub(super) fn key(self) -> (&'static str, Uuid) {
        match self {
            Self::Item(id) => ("item", id),
            Self::Series(id) => ("series", id),
            Self::Release(id) => ("release", id),
            Self::Movie(id) => ("movie", id),
        }
    }
    pub(super) fn columns(self) -> (Option<Uuid>, Option<Uuid>, Option<Uuid>, Option<Uuid>) {
        match self {
            Self::Item(id) => (Some(id), None, None, None),
            Self::Series(id) => (None, Some(id), None, None),
            Self::Release(id) => (None, None, Some(id), None),
            Self::Movie(id) => (None, None, None, Some(id)),
        }
    }
}
#[derive(Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(
    tag = "type",
    content = "id",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum WatchlistTarget {
    Series(Uuid),
    Movie(Uuid),
}
impl From<WatchlistTarget> for CollectionTarget {
    fn from(target: WatchlistTarget) -> Self {
        match target {
            WatchlistTarget::Series(id) => Self::Series(id),
            WatchlistTarget::Movie(id) => Self::Movie(id),
        }
    }
}
#[derive(Clone, Copy, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ChoiceKind {
    Movie,
    Series,
    Music,
    Book,
    Adult,
}
#[derive(Clone, Copy, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum WatchlistKind {
    Movie,
    Series,
}
#[derive(Clone, Copy, Default, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WatchlistSort {
    #[default]
    Added,
    Title,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CollectionChoice {
    pub target: CollectionTarget,
    pub library_id: Uuid,
    pub title: String,
    pub kind: String,
    pub year: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
    pub protected: bool,
    pub available: bool,
    pub watchlisted: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Collection {
    pub id: Uuid,
    pub library_id: Uuid,
    pub name: String,
    pub revision: i64,
    pub entry_count: i64,
    pub protected: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CollectionPage {
    pub items: Vec<Collection>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CollectionChoicePage {
    pub items: Vec<CollectionChoice>,
    pub next_cursor: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CollectionEntry {
    pub id: Uuid,
    pub position: i32,
    pub choice: CollectionChoice,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CollectionEntryPage {
    pub collection: Collection,
    pub items: Vec<CollectionEntry>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CollectionInput {
    pub library_id: Uuid,
    #[schema(max_length = 120)]
    pub name: String,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CollectionName {
    pub revision: i64,
    #[schema(max_length = 120)]
    pub name: String,
}
#[derive(Deserialize, IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct CollectionQuery {
    pub library_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ChoiceQuery {
    pub library_id: Option<Uuid>,
    #[param(inline)]
    pub kind: ChoiceKind,
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    #[param(max_length = 500)]
    pub cursor: Option<String>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct WatchlistQuery {
    pub library_id: Option<Uuid>,
    #[param(inline)]
    pub kind: Option<WatchlistKind>,
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    #[serde(default)]
    pub available: bool,
    #[serde(default)]
    #[param(inline)]
    pub sort: WatchlistSort,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct EntryQuery {
    pub cursor: Option<Uuid>,
    pub revision: Option<i64>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CollectionRevision {
    pub revision: i64,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CollectionEdit {
    pub revision: i64,
    pub action: CollectionAction,
}
#[derive(Deserialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum CollectionAction {
    Add {
        target: CollectionTarget,
    },
    #[schema(rename_all = "camelCase")]
    Remove {
        entry_id: Uuid,
    },
    #[schema(rename_all = "camelCase")]
    Move {
        entry_id: Uuid,
        before_id: Option<Uuid>,
    },
}
#[derive(Deserialize, ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct WatchlistInput {
    #[schema(schema_with = crate::api::closed_variants::<WatchlistTarget>)]
    pub target: WatchlistTarget,
    pub saved: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WatchlistEntry {
    pub id: Uuid,
    pub choice: CollectionChoice,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WatchlistPage {
    pub items: Vec<WatchlistEntry>,
    pub next_cursor: Option<Uuid>,
}
