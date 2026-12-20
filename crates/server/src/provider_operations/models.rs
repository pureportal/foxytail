use crate::{
    api::models::RequestState,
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
    #[schema(rename_all = "camelCase")]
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
        request: RequestState,
    },
    Metadata {
        patch: Patch,
    },
    #[schema(rename_all = "camelCase")]
    MetadataRefreshed {
        item_id: Uuid,
    },
    #[schema(rename_all = "camelCase")]
    ReleaseSearch {
        request_id: Uuid,
        search: ReleaseSearchResult,
    },
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Working,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct JobError {
    pub code: String,
    pub reason: String,
    #[serde(default)]
    pub message: String,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Job {
    pub id: Uuid,
    pub operation: String,
    pub status: JobStatus,
    pub progress: Option<f64>,
    pub result: Option<OperationResult>,
    pub error: Option<JobError>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
}

impl Job {
    pub(crate) fn described(mut self) -> Self {
        if let Some(error) = self.error.as_mut() {
            error.message = crate::error::describe(&error.reason).to_owned();
        }
        self
    }
}
