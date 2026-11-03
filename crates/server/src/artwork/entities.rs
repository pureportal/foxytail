use super::{
    models::{ArtworkKind, Target},
    scan::Scan,
    source::{self, Images, Source},
};
use crate::{AppState, jobs};
use anyhow::{Context, Result};
use serde_json::Value;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Entity {
    id: Uuid,
    path: Option<String>,
    probe: Option<Value>,
    revision: Option<String>,
    anchors: Vec<String>,
    name: Option<String>,
}

fn query(kind: ArtworkKind) -> &'static str {
    match kind {
        ArtworkKind::Movie => {
            "SELECT w.id,f.path,f.probe,f.file_revision AS revision,ARRAY[]::text[] AS anchors,NULL::text AS name FROM movie_works w JOIN LATERAL(SELECT f.path,f.probe,f.file_revision FROM movie_items m JOIN movie_editions e ON e.id=m.edition_id JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND f.available AND f.file_revision IS NOT NULL ORDER BY e.name NULLS FIRST,f.path,f.id LIMIT 1) f ON true WHERE w.library_id=$1 AND ($2::uuid IS NULL OR w.id>$2) ORDER BY w.id LIMIT 128"
        }
        ArtworkKind::Release => {
            "SELECT r.id,f.path,f.probe,f.file_revision AS revision,ARRAY[]::text[] AS anchors,NULL::text AS name FROM music_releases r JOIN LATERAL(SELECT f.path,f.probe,f.file_revision FROM music_tracks t JOIN music_discs d ON d.id=t.disc_id JOIN media_files f ON f.item_id=t.item_id WHERE t.release_id=r.id AND f.available AND f.file_revision IS NOT NULL ORDER BY d.number NULLS LAST,t.number NULLS LAST,f.path,f.id LIMIT 1) f ON true WHERE r.library_id=$1 AND ($2::uuid IS NULL OR r.id>$2) ORDER BY r.id LIMIT 128"
        }
        ArtworkKind::Series => {
            "SELECT s.id,NULL::text AS path,NULL::jsonb AS probe,NULL::text AS revision,ARRAY(SELECT x.external_id FROM tv_identifiers x WHERE x.series_id=s.id AND x.namespace='local:directory' ORDER BY x.external_id) AS anchors,NULL::text AS name FROM tv_series s WHERE s.library_id=$1 AND ($2::uuid IS NULL OR s.id>$2) ORDER BY s.id LIMIT 128"
        }
        ArtworkKind::Artist => {
            "SELECT a.id,NULL::text AS path,NULL::jsonb AS probe,NULL::text AS revision,ARRAY[]::text[] AS anchors,a.name FROM music_artists a WHERE a.library_id=$1 AND ($2::uuid IS NULL OR a.id>$2) AND EXISTS(SELECT 1 FROM music_credits c JOIN media_files f ON f.item_id=c.item_id WHERE c.artist_id=a.id AND f.available) ORDER BY a.id LIMIT 128"
        }
        ArtworkKind::Item => unreachable!(),
    }
}

fn root_for<'a>(roots: &'a [PathBuf], path: &Path) -> Result<&'a Path> {
    roots
        .iter()
        .filter(|root| crate::catalog::folders::contains(root, path))
        .max_by_key(|root| root.as_os_str().len())
        .map(PathBuf::as_path)
        .context("Artwork outside library folders")
}

async fn discover(
    state: &AppState,
    library: Uuid,
    roots: &[PathBuf],
    images: &Images,
    kind: ArtworkKind,
    entity: &Entity,
) -> Result<Option<Source>> {
    match kind {
        ArtworkKind::Movie | ArtworkKind::Release => {
            let media = Path::new(
                entity
                    .path
                    .as_deref()
                    .context("Artwork media unavailable")?,
            );
            let root = root_for(roots, media)?;
            let path = jobs::safe_path(root, media).await?;
            images
                .discover(
                    root,
                    source::Media {
                        path: &path,
                        probe: entity.probe.as_ref().context("Artwork probe unavailable")?,
                        revision: entity
                            .revision
                            .as_deref()
                            .context("Artwork revision unavailable")?,
                    },
                )
                .await
        }
        ArtworkKind::Series => {
            let Some(path) = entity
                .anchors
                .iter()
                .find_map(|anchor| images.series_poster(anchor))
            else {
                return Ok(None);
            };
            source::image(root_for(roots, &path)?, &path)
                .await
                .map(Some)
        }
        ArtworkKind::Artist => {
            let name = entity.name.as_deref().context("Artist unavailable")?;
            for image in images.artist_portraits(name) {
                let directory = image.parent().context("Artist directory unavailable")?;
                let prefix = format!(
                    "{}{separator}",
                    directory.display(),
                    separator = std::path::MAIN_SEPARATOR
                );
                let (identities, matches): (i64, bool) = sqlx::query_as("SELECT count(DISTINCT a.id),coalesce(bool_or(a.id=$1),false) FROM music_artists a JOIN music_credits c ON c.artist_id=a.id JOIN media_files f ON f.item_id=c.item_id WHERE a.library_id=$2 AND regexp_replace(lower(btrim(a.name)),'[[:space:]]+',' ','g')=$3 AND f.available AND starts_with(f.path,$4)").bind(entity.id).bind(library).bind(crate::music::metadata::normalized(name)).bind(prefix).fetch_one(&state.db).await?;
                if identities == 1 && matches {
                    return source::image(root_for(roots, &image)?, &image)
                        .await
                        .map(Some);
                }
            }
            Ok(None)
        }
        ArtworkKind::Item => unreachable!(),
    }
}

pub(super) async fn refresh(
    state: &AppState,
    scan: &Scan,
    roots: &[PathBuf],
    kinds: &[&str],
    images: &Images,
) -> Result<()> {
    let mut targets = Vec::new();
    for kind in kinds {
        let mapped: &[ArtworkKind] = match *kind {
            "movie" => &[ArtworkKind::Movie],
            "series" | "anime" => &[ArtworkKind::Series],
            "music" => &[ArtworkKind::Release, ArtworkKind::Artist],
            _ => &[],
        };
        for target in mapped {
            if !targets.contains(target) {
                targets.push(*target);
            }
        }
    }
    for kind in targets {
        let mut cursor: Option<Uuid> = None;
        loop {
            let rows: Vec<Entity> = sqlx::query_as(query(kind))
                .bind(scan.library)
                .bind(cursor)
                .fetch_all(&state.db)
                .await?;
            if rows.is_empty() {
                break;
            }
            for entity in rows {
                cursor = Some(entity.id);
                let local: bool = sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM artwork_selections WHERE target_kind=$1 AND target_id=$2 AND mode<>'local')")
                    .bind(kind.value()).bind(entity.id).fetch_one(&state.db).await?;
                if !local {
                    continue;
                }
                let source = discover(state, scan.library, roots, images, kind, &entity).await;
                let missing = matches!(source, Ok(None));
                if scan
                    .refresh_target(
                        state,
                        Target {
                            kind,
                            id: entity.id,
                        },
                        source,
                    )
                    .await
                    .is_err()
                {
                    tracing::warn!(
                        error_code = "entity_artwork_unavailable",
                        "Artwork excluded from scan"
                    );
                } else if missing {
                    super::automatic::enqueue(
                        state,
                        Target {
                            kind,
                            id: entity.id,
                        },
                    )
                    .await?;
                }
            }
        }
    }
    Ok(())
}
