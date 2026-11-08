use crate::{AppState, imports, jobs, media::subtitles};
use anyhow::{Result, ensure};
use std::path::Path;
use tokio::io::AsyncReadExt;
use uuid::Uuid;

#[derive(Clone, Copy)]
pub(super) enum Asset {
    Media,
    Book(&'static str),
    Subtitle(&'static str),
    Metadata,
}

pub(super) async fn validate(
    state: &AppState,
    path: &Path,
    kind: &str,
    asset: Asset,
) -> Result<()> {
    match asset {
        Asset::Subtitle(codec) => {
            subtitles::import_fingerprint(state, path, codec).await?;
        }
        Asset::Media => {
            ensure!(
                imports::matches_kind(&jobs::probe(state, path).await?, kind),
                "Media kind mismatch"
            );
        }
        Asset::Book(format) => {
            let mut head = Vec::with_capacity(128);
            tokio::fs::File::open(path)
                .await?
                .take(128)
                .read_to_end(&mut head)
                .await?;
            ensure!(
                crate::books::is_book_kind(kind) && crate::books::signature_matches(format, &head),
                "Book file mismatch"
            );
        }
        Asset::Metadata => {
            ensure!(
                matches!(kind, "series" | "anime"),
                "Television NFO library required"
            );
            let directory = path
                .parent()
                .ok_or_else(|| anyhow::anyhow!("NFO directory unavailable"))?;
            let document = crate::metadata::local::document(directory, path)
                .await?
                .ok_or_else(|| anyhow::anyhow!("NFO file unavailable"))?;
            ensure!(
                matches!(document.root.as_str(), "tvshow" | "episodedetails"),
                "Television NFO root required"
            );
        }
    }
    Ok(())
}

pub(super) async fn metadata_parent(
    state: &AppState,
    id: Uuid,
    parent: Option<Uuid>,
    source: &Path,
    destination: &Path,
) -> Result<()> {
    let (media_source,media_destination):(String,String)=sqlx::query_as("SELECT parent.source,parent.destination FROM import_journal j JOIN import_journal parent ON parent.id=j.media_import_id AND parent.library_id=j.library_id AND parent.acquisition_id=j.acquisition_id WHERE j.id=$1 AND parent.id=$2 AND parent.asset_kind='media' AND j.acquisition_id IS NOT NULL")
        .bind(id).bind(parent).fetch_one(&state.db).await?;
    for (media, metadata) in [
        (Path::new(&media_source), source),
        (Path::new(&media_destination), destination),
    ] {
        let name = metadata
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| anyhow::anyhow!("Unsupported NFO filename"))?;
        let media_directory = media
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Imported media directory required"))?;
        let metadata_directory = metadata
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Imported metadata directory required"))?;
        let adjacent = (media_directory == metadata_directory
            && media
                .with_extension("nfo")
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|expected| expected.eq_ignore_ascii_case(name)))
            || crate::television::sidecars::is_episode_sidecar(media, metadata);
        let series = name.eq_ignore_ascii_case("tvshow.nfo")
            && media_directory.starts_with(metadata_directory);
        ensure!(
            metadata
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("nfo"))
                && (adjacent || series),
            "NFO is not associated with imported media"
        );
    }
    Ok(())
}

pub(super) async fn caption_parent(
    state: &AppState,
    id: Uuid,
    parent: Option<Uuid>,
    source: &Path,
    destination: &Path,
) -> Result<()> {
    let (media_source, media_destination): (String, String) = sqlx::query_as(
        "SELECT parent.source,parent.destination FROM import_journal j JOIN import_journal parent ON parent.id=j.media_import_id AND parent.library_id=j.library_id AND parent.acquisition_id IS NOT DISTINCT FROM j.acquisition_id WHERE j.id=$1 AND parent.id=$2 AND parent.asset_kind='media'",
    ).bind(id).bind(parent).fetch_one(&state.db).await?;
    for (media, caption) in [
        (Path::new(&media_source), source),
        (Path::new(&media_destination), destination),
    ] {
        ensure!(
            subtitles::group(&[media.to_owned()], vec![caption.to_owned()]).contains_key(media),
            "Subtitle is not adjacent to imported media"
        );
    }
    Ok(())
}
