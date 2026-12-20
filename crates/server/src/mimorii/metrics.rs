use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MetricDefinition {
    pub key: &'static str,
    pub label: &'static str,
    pub group: &'static str,
    #[serde(skip)]
    #[schema(ignore)]
    pub(crate) query: Option<&'static str>,
}

pub fn definitions() -> Vec<MetricDefinition> {
    vec![
        MetricDefinition {
            key: "serverId",
            label: "Server ID",
            group: "Identity",
            query: None,
        },
        MetricDefinition {
            key: "version",
            label: "Foxytail version",
            group: "Identity",
            query: None,
        },
        MetricDefinition {
            key: "database",
            label: "Database health",
            group: "Health",
            query: None,
        },
        MetricDefinition {
            key: "redis",
            label: "Redis health",
            group: "Health",
            query: None,
        },
        MetricDefinition {
            key: "downloadsQueued",
            label: "Queued downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsActive",
            label: "Active downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsPaused",
            label: "Paused downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsProcessing",
            label: "Post-processing downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsFailed",
            label: "Failed downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsAttention",
            label: "Downloads needing attention",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsMissing",
            label: "Missing downloads",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadsStale",
            label: "Overdue download updates",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "importsPending",
            label: "Pending imports",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "importsAttention",
            label: "Imports needing attention",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadCompletions24h",
            label: "Download completions (24h)",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloadFailures24h",
            label: "Download failures (24h)",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "downloaderSyncFailures",
            label: "Downloader sync failures",
            group: "Downloads",
            query: None,
        },
        MetricDefinition {
            key: "jobsQueued",
            label: "Ready jobs",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "jobsRunning",
            label: "Running jobs",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "jobsFailed",
            label: "Failed jobs",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "jobsStalled",
            label: "Stalled jobs",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "jobsRetrying",
            label: "Retrying jobs",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "scansFailed",
            label: "Failed scans",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "transcodesFailed",
            label: "Failed transcodes",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "libraryFoldersUnavailable",
            label: "Unavailable library folders",
            group: "Processing",
            query: None,
        },
        MetricDefinition {
            key: "libraries",
            label: "Libraries",
            group: "Library",
            query: Some("SELECT count(*) FROM libraries"),
        },
        MetricDefinition {
            key: "movies",
            label: "Movies",
            group: "Library",
            query: Some("SELECT count(*) FROM movie_works"),
        },
        MetricDefinition {
            key: "movieEditions",
            label: "Movie editions",
            group: "Library",
            query: Some("SELECT count(*) FROM movie_editions"),
        },
        MetricDefinition {
            key: "series",
            label: "Series",
            group: "Library",
            query: Some("SELECT count(*) FROM tv_series WHERE kind='series'"),
        },
        MetricDefinition {
            key: "animeSeries",
            label: "Anime series",
            group: "Library",
            query: Some("SELECT count(*) FROM tv_series WHERE kind='anime'"),
        },
        MetricDefinition {
            key: "seasons",
            label: "Seasons",
            group: "Library",
            query: Some("SELECT count(*) FROM tv_seasons"),
        },
        MetricDefinition {
            key: "episodes",
            label: "Episodes",
            group: "Library",
            query: Some("SELECT count(DISTINCT episode_id) FROM tv_episode_items"),
        },
        MetricDefinition {
            key: "artists",
            label: "Music artists",
            group: "Library",
            query: Some("SELECT count(*) FROM music_artists"),
        },
        MetricDefinition {
            key: "albums",
            label: "Music albums",
            group: "Library",
            query: Some("SELECT count(*) FROM music_release_groups"),
        },
        MetricDefinition {
            key: "tracks",
            label: "Music tracks",
            group: "Library",
            query: Some("SELECT count(*) FROM music_tracks"),
        },
        MetricDefinition {
            key: "mediaFiles",
            label: "Media files",
            group: "Storage",
            query: Some("SELECT count(*) FROM media_files"),
        },
        MetricDefinition {
            key: "unavailableFiles",
            label: "Unavailable media files",
            group: "Storage",
            query: Some("SELECT count(*) FROM media_files WHERE NOT available"),
        },
        MetricDefinition {
            key: "mediaBytes",
            label: "Media size (bytes)",
            group: "Storage",
            query: Some("SELECT COALESCE(sum(size),0)::bigint FROM media_files"),
        },
        MetricDefinition {
            key: "accounts",
            label: "Accounts",
            group: "Activity",
            query: Some("SELECT count(*) FROM accounts"),
        },
        MetricDefinition {
            key: "profiles",
            label: "Profiles",
            group: "Activity",
            query: Some("SELECT count(*) FROM profiles"),
        },
        MetricDefinition {
            key: "activeSessions",
            label: "Active sign-ins",
            group: "Activity",
            query: Some("SELECT count(*) FROM sessions WHERE NOT revoked AND expires_at>now()"),
        },
        MetricDefinition {
            key: "playbackSessions",
            label: "Open playback sessions",
            group: "Activity",
            query: Some(
                "SELECT count(*) FROM playback_sessions WHERE NOT cancelled AND expires_at>now()",
            ),
        },
        MetricDefinition {
            key: "requestsPending",
            label: "Pending requests",
            group: "Requests",
            query: Some(
                "SELECT count(*) FROM requests WHERE status NOT IN ('available','cancelled','rejected','needs_attention')",
            ),
        },
        MetricDefinition {
            key: "requestsAttention",
            label: "Requests needing attention",
            group: "Requests",
            query: Some("SELECT count(*) FROM requests WHERE status='needs_attention'"),
        },
        MetricDefinition {
            key: "integrationsEnabled",
            label: "Enabled integrations",
            group: "Health",
            query: Some("SELECT count(*) FROM integrations WHERE enabled"),
        },
    ]
}

#[derive(Clone, Default, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReportingPolicy {
    pub enabled: bool,
    pub report_problems: bool,
    #[schema(schema_with = crate::api::labels)]
    pub metrics: Vec<String>,
}

impl ReportingPolicy {
    pub(crate) fn validate(&self) -> ApiResult<()> {
        let known = definitions();
        if self.metrics.len() > known.len()
            || self
                .metrics
                .iter()
                .any(|key| !known.iter().any(|m| m.key == key))
        {
            return Err(ApiError(StatusCode::BAD_REQUEST, "mimorii_invalid_metrics"));
        }
        Ok(())
    }
}
