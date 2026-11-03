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
#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionChoice {
    pub target: CollectionTarget,
    pub library_id: Uuid,
    pub title: String,
    pub kind: String,
    pub protected: bool,
    pub available: bool,
    pub watchlisted: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct Collection {
    pub id: Uuid,
    pub library_id: Uuid,
    pub name: String,
    pub revision: i64,
    pub entry_count: i64,
    pub protected: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionPage {
    pub items: Vec<Collection>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionChoicePage {
    pub items: Vec<CollectionChoice>,
    pub next_cursor: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionEntry {
    pub id: Uuid,
    pub position: i32,
    pub choice: CollectionChoice,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionEntryPage {
    pub collection: Collection,
    pub items: Vec<CollectionEntry>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CollectionInput {
    pub library_id: Uuid,
    pub name: String,
}
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CollectionName {
    pub revision: i64,
    pub name: String,
}
#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in=Query)]
pub struct CollectionQuery {
    pub library_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in=Query)]
pub struct ChoiceQuery {
    pub library_id: Option<Uuid>,
    #[serde(default)]
    pub query: String,
    pub cursor: Option<String>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in=Query)]
pub struct EntryQuery {
    pub cursor: Option<Uuid>,
    pub revision: Option<i64>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CollectionRevision {
    pub revision: i64,
}
#[derive(Deserialize, ToSchema)]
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
    Remove {
        entry_id: Uuid,
    },
    Move {
        entry_id: Uuid,
        before_id: Option<Uuid>,
    },
}
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct WatchlistInput {
    pub target: CollectionTarget,
    pub saved: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct WatchlistEntry {
    pub id: Uuid,
    pub choice: CollectionChoice,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct WatchlistPage {
    pub items: Vec<WatchlistEntry>,
    pub next_cursor: Option<Uuid>,
}
