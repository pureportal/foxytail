use tracing::{Event, Level, Subscriber};
use tracing_log::NormalizeEvent;
use tracing_subscriber::{
    fmt::{
        FmtContext, FormatEvent, FormatFields,
        format::{Format, Json, Writer},
    },
    layer::SubscriberExt,
    registry::LookupSpan,
    util::SubscriberInitExt,
};

struct PrivateDiagnostics(Format<Json>);

impl Default for PrivateDiagnostics {
    fn default() -> Self {
        Self(tracing_subscriber::fmt::format().json())
    }
}

impl<S, N> FormatEvent<S, N> for PrivateDiagnostics
where
    S: Subscriber + for<'lookup> LookupSpan<'lookup>,
    N: for<'writer> FormatFields<'writer> + 'static,
{
    fn format_event(
        &self,
        context: &FmtContext<'_, S, N>,
        mut writer: Writer<'_>,
        event: &Event<'_>,
    ) -> std::fmt::Result {
        let normalized = event.normalized_metadata();
        let metadata = normalized.as_ref().unwrap_or_else(|| event.metadata());
        if metadata.target() == "notify" || metadata.target().starts_with("notify::") {
            if matches!(*metadata.level(), Level::ERROR | Level::WARN) {
                return writeln!(
                    writer,
                    "{}",
                    serde_json::json!({
                        "timestamp":chrono::Utc::now().to_rfc3339(),
                        "level":metadata.level().as_str(),
                        "target":"media_server::catalog::watch",
                        "fields":{
                            "error_code":"library_watch_unavailable",
                            "message":"Filesystem watcher reported an error"
                        }
                    })
                );
            }
            return Ok(());
        }
        self.0.format_event(context, writer, event)
    }
}

pub fn init() {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .with(
            tracing_subscriber::fmt::layer()
                .json()
                .event_format(PrivateDiagnostics::default()),
        )
        .init();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Seek, SeekFrom};

    #[test]
    fn dependency_paths_stay_private_even_when_diagnostics_explicitly_enable_them() {
        let mut captured = tempfile::tempfile().unwrap();
        let writer = captured.try_clone().unwrap();
        let subscriber = tracing_subscriber::registry()
            .with(tracing_subscriber::EnvFilter::new(
                "trace,notify::windows=trace,notify::inotify=trace",
            ))
            .with(
                tracing_subscriber::fmt::layer()
                    .json()
                    .event_format(PrivateDiagnostics::default())
                    .with_writer(writer),
            );
        tracing_log::LogTracer::init().unwrap();
        tracing::subscriber::with_default(subscriber, || {
            log::error!(target: "notify::windows", "Private directory C:/private/library");
            log::trace!(target: "notify::inotify", "Private directory /private/library");
            log::warn!(target: "notify", "Private library title");
            tracing::warn!(
                error_code = "library_watch_unavailable",
                "Library watch retry scheduled"
            );
            log::info!(target: "notify_other", "Independent diagnostic");
        });
        captured.seek(SeekFrom::Start(0)).unwrap();
        let mut output = String::new();
        captured.read_to_string(&mut output).unwrap();
        assert!(!output.contains("Private"));
        assert!(!output.contains("private/library"));
        assert!(output.contains("library_watch_unavailable"));
        assert!(output.contains("Filesystem watcher reported an error"));
        assert!(output.contains("Independent diagnostic"));
    }
}
