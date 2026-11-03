use crate::{
    api::models::RequestCreated,
    integrations::{
        diagnostics::Diagnostic,
        indexer::models::{IndexerCapabilities, ReleaseSearchResult},
    },
    metadata::{providers::Patch, search::models::SearchPage},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum OperationResult {
    ArtworkUpdated {
        kind: crate::artwork::models::ArtworkKind,
        id: Uuid,
    },
    DownloadQueued {
        request_id: Uuid,
        acquisition_id: Uuid,
    },
    Diagnostic {
        diagnostic: Diagnostic,
    },
    Capabilities {
        capabilities: IndexerCapabilities,
    },
    Search {
        page: SearchPage,
    },
    Request {
        request: RequestCreated,
    },
    Metadata {
        patch: Patch,
    },
    MetadataRefreshed {
        item_id: Uuid,
    },
    ReleaseSearch {
        request_id: Uuid,
        search: ReleaseSearchResult,
    },
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum OperationState {
    Queued,
    Running,
    Ready,
    Failed,
    Cancelled,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct ProviderOperation {
    pub id: Uuid,
    pub operation: String,
    pub state: OperationState,
    pub result: Option<OperationResult>,
    pub error_code: Option<String>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct OperationStarted {
    pub id: Uuid,
}
