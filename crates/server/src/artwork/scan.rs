use super::{
    cleanup,
    models::{ArtworkKind, Target},
    render, source, storage,
    writer::Writer,
};
use crate::AppState;
use anyhow::{Result, ensure};
use std::{collections::HashSet, path::Path};
use uuid::Uuid;

#[cfg(test)]
mod tests;

pub(crate) struct Scan {
    pub(super) library: Uuid,
}

impl Scan {
    pub(crate) async fn begin(state: &AppState, library: Uuid) -> Result<Self> {
        let writer = Writer::acquire(state).await?;
        if cleanup::sweep_library(state, library).await.is_err() {
            tracing::warn!(
                error_code = "artwork_maintenance_failed",
                "Artwork cleanup deferred"
            );
        }
        writer.release().await?;
        Ok(Self { library })
    }

    pub(crate) async fn refresh(
        &self,
        state: &AppState,
        item: Uuid,
        root: &Path,
        media: source::Media<'_>,
        images: &source::Images,
    ) -> Result<()> {
        let discovered = images.discover(root, media).await;
        if matches!(&discovered, Ok(None)) {
            let linked: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM artwork_links WHERE target_kind='item' AND target_id=$1)")
                .bind(item).fetch_one(&state.db).await?;
            if !linked {
                return Ok(());
            }
        }
        let writer = Writer::acquire(state).await?;
        let result = self
            .refresh_target(
                state,
                Target {
                    kind: ArtworkKind::Item,
                    id: item,
                },
                discovered,
            )
            .await;
        writer.release().await?;
        result
    }

    pub(super) async fn refresh_target(
        &self,
        state: &AppState,
        target: Target,
        discovered: Result<Option<source::Source>>,
    ) -> Result<()> {
        let selection: Option<(String, Uuid)> = sqlx::query_as(
            "SELECT mode,generation FROM artwork_selections WHERE target_kind=$1 AND target_id=$2",
        )
        .bind(target.kind.value())
        .bind(target.id)
        .fetch_optional(&state.db)
        .await?;
        if selection.as_ref().is_some_and(|(mode, _)| mode != "local") {
            return Ok(());
        }
        let generation = selection.map(|(_, generation)| generation);
        let source = match discovered {
            Ok(Some(source)) => source,
            other => {
                let detached: Vec<String> = sqlx::query_scalar("DELETE FROM artwork_links WHERE target_kind=$1 AND target_id=$2 AND library_id=$3 AND (SELECT generation FROM artwork_selections WHERE target_kind=$1 AND target_id=$2) IS NOT DISTINCT FROM $4::uuid RETURNING fingerprint").bind(target.kind.value()).bind(target.id).bind(self.library).bind(generation).fetch_all(&state.db).await?;
                cleanup::collect(state, self.library, Some(&detached)).await?;
                other?;
                return Ok(());
            }
        };
        let stale: Vec<String> = sqlx::query_scalar("DELETE FROM artwork_links WHERE library_id=$1 AND source_key=$2 AND source_revision<>$3 RETURNING fingerprint").bind(self.library).bind(&source.key).bind(&source.revision).fetch_all(&state.db).await?;
        let stale: Vec<_> = stale
            .into_iter()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        cleanup::collect(state, self.library, Some(&stale)).await?;
        let cached: Option<storage::Blob> = sqlx::query_as("SELECT b.library_id,b.fingerprint,b.bytes,b.width,b.height FROM artwork_links a JOIN artwork_blobs b USING(library_id,fingerprint) WHERE a.library_id=$1 AND a.source_key=$2 AND a.source_revision=$3 AND b.ready LIMIT 1").bind(self.library).bind(&source.key).bind(&source.revision).fetch_optional(&state.db).await?;
        let blob = if let Some(blob) = cached
            && storage::read(state, &blob).await.is_ok()
        {
            blob
        } else {
            let detached: Vec<String> = sqlx::query_scalar(
                "DELETE FROM artwork_links WHERE target_kind=$1 AND target_id=$2 AND library_id=$3 AND (SELECT generation FROM artwork_selections WHERE target_kind=$1 AND target_id=$2) IS NOT DISTINCT FROM $4::uuid RETURNING fingerprint",
            )
            .bind(target.kind.value())
            .bind(target.id)
            .bind(self.library)
            .bind(generation)
            .fetch_all(&state.db)
            .await?;
            cleanup::collect(state, self.library, Some(&detached)).await?;
            storage::store(state, self.library, render::render(state, &source).await?).await?
        };
        ensure!(
            crate::media::file_revision::capture(&source.path).await? == source.snapshot,
            "Artwork source changed"
        );
        let (table, _, column) = target.kind.relation();
        let sql = format!(
            "INSERT INTO artwork_links({column},library_id,fingerprint,source_key,source_revision) SELECT t.id,t.library_id,$3,$4,$5 FROM {table} t LEFT JOIN artwork_selections s ON s.target_kind=$6 AND s.target_id=t.id WHERE t.id=$1 AND t.library_id=$2 AND coalesce(s.mode,'local')='local' AND s.generation IS NOT DISTINCT FROM $7::uuid ON CONFLICT(target_kind,target_id) DO UPDATE SET library_id=excluded.library_id,fingerprint=excluded.fingerprint,source_key=excluded.source_key,source_revision=excluded.source_revision,credit=NULL,refreshed_at=now()"
        );
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(target.id)
            .bind(self.library)
            .bind(blob.fingerprint)
            .bind(source.key)
            .bind(source.revision)
            .bind(target.kind.value())
            .bind(generation)
            .execute(&state.db)
            .await?;
        Ok(())
    }

    pub(crate) async fn finish(
        self,
        state: &AppState,
        roots: &[std::path::PathBuf],
        kinds: &[&str],
        images: &source::Images,
    ) -> Result<()> {
        let writer = Writer::acquire(state).await?;
        if super::entities::refresh(state, &self, roots, kinds, images)
            .await
            .is_err()
        {
            tracing::warn!(
                error_code = "entity_artwork_unavailable",
                "Artwork indexing deferred"
            );
        }
        let result = cleanup::sweep_library(state, self.library).await;
        writer.release().await?;
        result
    }
}
