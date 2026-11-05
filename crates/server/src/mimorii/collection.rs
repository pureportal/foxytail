use super::{ReportingPolicy, metrics, operations::Operations};
use crate::AppState;
use serde_json::{Map, Value, json};
use std::time::Duration;

pub(super) async fn collect(
    state: &AppState,
    policy: &ReportingPolicy,
) -> (Map<String, Value>, Vec<String>) {
    let definitions = metrics::definitions();
    let selected: Vec<_> = definitions
        .iter()
        .filter(|metric| policy.metrics.iter().any(|key| key == metric.key))
        .collect();
    let mut values = Map::new();
    for metric in &selected {
        values.insert(metric.key.into(), Value::Null);
    }
    if values.contains_key("serverId") {
        values.insert("serverId".into(), json!(state.server_id));
    }
    if values.contains_key("version") {
        values.insert("version".into(), json!(env!("CARGO_PKG_VERSION")));
    }
    if values.contains_key("database") {
        let ok = tokio::time::timeout(
            Duration::from_secs(2),
            sqlx::query("SELECT 1").execute(&state.db),
        )
        .await
        .is_ok_and(|r| r.is_ok());
        values.insert("database".into(), json!(ok));
    }
    if values.contains_key("redis") {
        let mut redis = state.redis.clone();
        let ok = tokio::time::timeout(
            Duration::from_secs(2),
            redis::cmd("PING").query_async::<String>(&mut redis),
        )
        .await
        .is_ok_and(|r| r.is_ok());
        values.insert("redis".into(), json!(ok));
    }
    if selected
        .iter()
        .any(|m| matches!(m.group, "Downloads" | "Processing"))
    {
        match tokio::time::timeout(Duration::from_secs(3), Operations::collect(&state.db)).await {
            Ok(Ok(operations)) => {
                if let Value::Object(metrics) = json!(operations) {
                    for (key, value) in metrics {
                        if values.contains_key(&key) {
                            values.insert(key, value);
                        }
                    }
                }
            }
            _ => tracing::warn!(
                error_code = "mimorii_metrics_unavailable",
                "Operational metrics unavailable"
            ),
        }
    }
    let queries: Vec<_> = selected
        .iter()
        .filter_map(|m| m.query.map(|query| format!("'{}',({query})", m.key)))
        .collect();
    if !queries.is_empty() {
        let sql = format!("SELECT jsonb_build_object({})", queries.join(","));
        let result = tokio::time::timeout(
            Duration::from_secs(3),
            sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(sql.as_str())).fetch_one(&state.db),
        )
        .await;
        match result {
            Ok(Ok(Value::Object(metrics))) => values.extend(metrics),
            _ => tracing::warn!(
                error_code = "mimorii_metrics_unavailable",
                "Catalog metrics unavailable"
            ),
        }
    }
    let mut problems = Vec::new();
    if policy.report_problems {
        for metric in selected {
            let value = &values[metric.key];
            if value.is_null()
                || value == false
                || (matches!(
                    metric.key,
                    "downloadsFailed"
                        | "downloadsAttention"
                        | "downloadsMissing"
                        | "downloadsStale"
                        | "importsAttention"
                        | "jobsFailed"
                        | "jobsStalled"
                        | "scansFailed"
                        | "transcodesFailed"
                        | "downloaderSyncFailures"
                        | "libraryFoldersUnavailable"
                        | "unavailableFiles"
                        | "requestsAttention"
                ) && value.as_i64().is_some_and(|n| n > 0))
            {
                problems.push(format!(
                    "{}: {}",
                    metric.label,
                    if value.is_null() {
                        "unavailable".into()
                    } else {
                        value.to_string()
                    }
                ));
            }
        }
    }
    (values, problems)
}
