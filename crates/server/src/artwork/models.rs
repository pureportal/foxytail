use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum ArtworkKind {
    Item,
    Movie,
    Series,
    Release,
    Artist,
}

impl ArtworkKind {
    pub(crate) fn value(self) -> &'static str {
        match self {
            Self::Item => "item",
            Self::Movie => "movie",
            Self::Series => "series",
            Self::Release => "release",
            Self::Artist => "artist",
        }
    }

    pub(super) fn relation(self) -> (&'static str, &'static str, &'static str) {
        match self {
            Self::Item => ("items", "i", "item_id"),
            Self::Movie => ("movie_works", "w", "movie_id"),
            Self::Series => ("tv_series", "s", "series_id"),
            Self::Release => ("music_releases", "r", "release_id"),
            Self::Artist => ("music_artists", "a", "artist_id"),
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub(crate) struct Target {
    pub kind: ArtworkKind,
    pub id: Uuid,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkRef {
    pub kind: ArtworkKind,
    pub id: Uuid,
    pub fingerprint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backdrop_fingerprint: Option<String>,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ArtworkVariant {
    #[default]
    Poster,
    Backdrop,
}

#[derive(Default, Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ArtworkQuery {
    #[serde(default)]
    #[param(inline)]
    pub variant: ArtworkVariant,
    #[param(pattern = "^[a-f0-9]{64}$")]
    pub fingerprint: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkCredit {
    pub provider: String,
    pub attribution: String,
    pub source_url: String,
    pub terms_url: String,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ArtworkMode {
    Local,
    Provider,
    Custom,
    None,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(tag = "mode", rename_all = "snake_case", deny_unknown_fields)]
pub enum ArtworkSelectionInput {
    Local,
    None,
    #[schema(rename_all = "camelCase")]
    Provider {
        integration_id: Uuid,
        reference: crate::metadata::providers::Reference,
    },
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkProviderChoice {
    pub integration_id: Uuid,
    pub name: String,
    pub provider: String,
    pub entities: Vec<String>,
    pub references: Vec<crate::metadata::providers::Reference>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkSelection {
    pub mode: ArtworkMode,
    pub integration_id: Option<Uuid>,
    pub reference: Option<crate::metadata::providers::Reference>,
    pub providers: Vec<ArtworkProviderChoice>,
    pub artwork: Option<ArtworkRef>,
    pub refreshed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub refreshes: bool,
    pub scan: Option<crate::api::models::WorkerJob>,
    pub pending: Option<crate::provider_operations::models::Job>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkSelectionChanged {
    pub operation_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkCandidate {
    pub file: String,
    pub width: u32,
    pub height: u32,
    pub language: Option<String>,
    pub rating: f64,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkCandidates {
    pub posters: Vec<ArtworkCandidate>,
    pub backdrops: Vec<ArtworkCandidate>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ArtworkCandidateQuery {
    pub kind: ArtworkKind,
    pub integration_id: Uuid,
    #[param(max_length = 40)]
    pub entity: String,
    #[param(max_length = 100)]
    pub provider_id: String,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ArtworkTarget {
    pub kind: ArtworkKind,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ArtworkUpload {
    pub kind: ArtworkKind,
    pub variant: ArtworkVariant,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ArtworkImageInput {
    pub variant: ArtworkVariant,
    pub integration_id: Uuid,
    pub reference: crate::metadata::providers::Reference,
    #[schema(max_length = 300)]
    pub file: String,
}
