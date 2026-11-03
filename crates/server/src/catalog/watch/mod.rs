mod signals;
#[cfg(test)]
mod tests;

use crate::{AppState, jobs};
use anyhow::Result;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::json;
use signals::{Hint, Scope, Signals};
use sqlx::PgConnection;
use std::{
    collections::HashSet,
    path::PathBuf,
    time::{Duration, Instant},
};
use uuid::Uuid;

struct Root {
    id: Uuid,
    path: PathBuf,
    revision: i64,
    available: bool,
    parent: Option<PathBuf>,
}

struct LibraryWatcher {
    backend: RecommendedWatcher,
    signals: Signals,
    parents: HashSet<PathBuf>,
}

impl LibraryWatcher {
    fn new() -> Result<Self> {
        let signals = Signals::default();
        let events = signals.clone();
        let backend = RecommendedWatcher::new(
            move |event| events.accept(event, Instant::now()),
            notify::Config::default().with_follow_symlinks(false),
        )?;
        Ok(Self {
            backend,
            signals,
            parents: HashSet::new(),
        })
    }

    fn reconcile(&mut self, roots: Vec<Root>) {
        let now = Instant::now();
        let parents: HashSet<_> = roots
            .iter()
            .filter_map(|root| root.parent.clone())
            .collect();
        for parent in self.parents.difference(&parents) {
            if self.backend.unwatch(parent).is_err() {
                tracing::warn!(
                    error_code = "library_parent_unwatch_failed",
                    "Library parent watch removal failed"
                );
            }
        }
        self.parents.retain(|parent| parents.contains(parent));
        for parent in parents
            .difference(&self.parents)
            .cloned()
            .collect::<Vec<_>>()
        {
            match self.backend.watch(&parent, RecursiveMode::NonRecursive) {
                Ok(()) => {
                    self.parents.insert(parent);
                }
                Err(_) => tracing::warn!(
                    error_code = "library_parent_watch_unavailable",
                    "Library parent watch registration failed"
                ),
            }
        }
        let current: HashSet<_> = roots.iter().map(|root| root.id).collect();
        let obsolete = {
            let mut scopes = self
                .signals
                .0
                .lock()
                .expect("Library watch signals poisoned");
            let obsolete: Vec<_> = scopes
                .keys()
                .copied()
                .filter(|id| !current.contains(id))
                .collect();
            obsolete
                .into_iter()
                .filter_map(|id| scopes.remove(&id))
                .collect::<Vec<_>>()
        };
        for scope in obsolete {
            if scope.watching && self.backend.unwatch(&scope.root).is_err() {
                tracing::warn!(
                    error_code = "library_unwatch_failed",
                    "Library watch removal failed"
                );
            }
        }
        for root in roots {
            let replaced = {
                let mut scopes = self
                    .signals
                    .0
                    .lock()
                    .expect("Library watch signals poisoned");
                if scopes
                    .get(&root.id)
                    .is_some_and(|scope| scope.root != root.path || scope.revision != root.revision)
                {
                    scopes.remove(&root.id)
                } else {
                    None
                }
            };
            if let Some(scope) = replaced.filter(|scope| scope.watching)
                && self.backend.unwatch(&scope.root).is_err()
            {
                tracing::warn!(
                    error_code = "library_unwatch_failed",
                    "Library watch removal failed"
                );
            }
            let (watching, rearm) = {
                let mut scopes = self
                    .signals
                    .0
                    .lock()
                    .expect("Library watch signals poisoned");
                let scope = scopes
                    .entry(root.id)
                    .or_insert_with(|| Scope::new(root.path.clone(), root.revision, now));
                (scope.watching, std::mem::take(&mut scope.rearm))
            };
            if watching && (rearm || !root.available) {
                if self.backend.unwatch(&root.path).is_err() {
                    tracing::warn!(
                        error_code = "library_unwatch_failed",
                        "Library watch removal failed"
                    );
                }
                let mut scopes = self
                    .signals
                    .0
                    .lock()
                    .expect("Library watch signals poisoned");
                let scope = scopes
                    .get_mut(&root.id)
                    .expect("Library watch scope missing");
                scope.watching = false;
                scope.mark(now);
            }
            if root.available && (!watching || rearm) {
                match self.backend.watch(&root.path, RecursiveMode::Recursive) {
                    Ok(()) => {
                        let mut scopes = self
                            .signals
                            .0
                            .lock()
                            .expect("Library watch signals poisoned");
                        let scope = scopes
                            .get_mut(&root.id)
                            .expect("Library watch scope missing");
                        scope.watching = true;
                        scope.mark(now);
                    }
                    Err(_) => tracing::warn!(
                        error_code = "library_watch_unavailable",
                        "Library watch registration failed"
                    ),
                }
            }
        }
    }
}

async fn roots(state: &AppState) -> Result<Vec<Root>> {
    let rows: Vec<(Uuid, String, i64)> = sqlx::query_as(
        "SELECT f.id,f.path,l.scan_schedule_revision FROM libraries l JOIN library_folders f ON f.library_id=l.id WHERE l.scan_interval_seconds IS NOT NULL ORDER BY f.id"
    ).fetch_all(&state.db).await?;
    let mut roots = Vec::with_capacity(rows.len());
    for (id, path, revision) in rows {
        let path = PathBuf::from(path);
        let available = match crate::catalog::roots::resolve_library(&state.config, &path).await {
            Ok(validated) => tokio::fs::metadata(validated)
                .await
                .is_ok_and(|metadata| metadata.is_dir()),
            Err(_) => false,
        };
        let parent = if let Some(parent) = path.parent() {
            crate::catalog::roots::resolve_library(&state.config, parent)
                .await
                .ok()
        } else {
            None
        };
        roots.push(Root {
            id,
            path,
            revision,
            available,
            parent,
        });
    }
    Ok(roots)
}

async fn enqueue(state: &AppState, hint: &Hint) -> Result<()> {
    let mut tx = state.db.begin().await?;
    let library: Option<Uuid> = sqlx::query_scalar(
        "SELECT l.id FROM libraries l JOIN library_folders f ON f.library_id=l.id WHERE f.id=$1 AND l.scan_schedule_revision=$2 AND f.path=$3 AND l.scan_interval_seconds IS NOT NULL FOR UPDATE OF l"
    ).bind(hint.id).bind(hint.revision).bind(hint.root.to_string_lossy().as_ref()).fetch_optional(&mut *tx).await?;
    if let Some(library) = library {
        jobs::enqueue_in(
            &mut tx,
            "scan",
            json!({"library_id":library}),
            format!("scan:{library}"),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn maintain(state: &AppState, lease: &mut PgConnection) -> Result<()> {
    let mut watcher = tokio::task::spawn_blocking(LibraryWatcher::new).await??;
    let mut timer = tokio::time::interval(Duration::from_secs(1));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut next_reconcile = Instant::now();
    loop {
        timer.tick().await;
        sqlx::query("SELECT 1").execute(&mut *lease).await?;
        if Instant::now() >= next_reconcile {
            let roots = roots(state).await?;
            watcher = tokio::task::spawn_blocking(move || {
                watcher.reconcile(roots);
                watcher
            })
            .await?;
            next_reconcile = Instant::now() + Duration::from_secs(5);
        }
        for hint in watcher.signals.ready(Instant::now()) {
            enqueue(state, &hint).await?;
            watcher.signals.acknowledge(&hint);
        }
    }
}

async fn lead(state: &AppState) -> Result<()> {
    let mut lease = state.db.acquire().await?;
    lease.close_on_drop();
    let leader: bool = sqlx::query_scalar("SELECT pg_try_advisory_lock(hashtextextended($1,0))")
        .bind(format!("foxytail:{}:library_watch", state.config.schema))
        .fetch_one(&mut *lease)
        .await?;
    if !leader {
        return Ok(());
    }
    let result = maintain(state, &mut lease).await;
    lease.close().await?;
    result
}

pub async fn run(state: &AppState) -> Result<()> {
    loop {
        if lead(state).await.is_err() {
            tracing::warn!(
                error_code = "library_watch_unavailable",
                "Library watch retry scheduled"
            );
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}
