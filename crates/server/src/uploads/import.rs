mod book;

use super::{UploadTarget, received_file, remove};
use crate::{
    AppState,
    acquisition_import::{
        destination::available_name,
        naming::{self, FileQuality, TitleIdentity},
    },
    catalog::{
        destinations::{self, Title},
        folders::{self, Folder},
        sections::Section,
    },
    imports,
    integrations::indexer::release_name,
    jobs,
    metadata::providers::{ContentScope, Reference},
};
use anyhow::{Context, Result};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Pending {
    profile_id: Uuid,
    name: String,
    target: Value,
    protected: bool,
    state: String,
    season: Option<i32>,
    episode: Option<i32>,
}

struct Plan {
    library: Uuid,
    kind: String,
    root: PathBuf,
    folder: Option<String>,
    identity: TitleIdentity,
}

enum Outcome {
    Imported,
    Attention(&'static str),
}

pub(crate) async fn run(state: &AppState, id: Uuid) -> Result<()> {
    let outcome = import(state, id).await;
    let (next, code) = match &outcome {
        Ok(Outcome::Imported) => return Ok(()),
        Ok(Outcome::Attention(code)) => ("needs_attention", *code),
        Err(error) => {
            tracing::warn!(error_code = "upload_import_failed", cause = %error, "Upload import stopped");
            ("failed", "upload_import_failed")
        }
    };
    sqlx::query("UPDATE uploads SET state=$2,error_code=$3,updated_at=now() WHERE id=$1 AND state='importing'")
        .bind(id)
        .bind(next)
        .bind(code)
        .execute(&state.db)
        .await?;
    Ok(())
}

fn title_directory(folder: &Folder, file: &Path) -> Option<String> {
    let depth = Path::new(&folder.path).components().count();
    let components: Vec<_> = file.components().collect();
    (components.len() > depth + 1)
        .then(|| components[depth].as_os_str().to_str().map(str::to_owned))
        .flatten()
}

fn external(ids: &Value, key: &str) -> Option<String> {
    ids[key]["id"].as_str().map(str::to_owned)
}

async fn anime_title(
    connection: &mut sqlx::PgConnection,
    entity: &str,
    tmdb: Option<&str>,
) -> Result<bool> {
    let Some(tmdb) = tmdb else {
        return Ok(false);
    };
    Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM title_details d WHERE d.provider='tmdb' AND d.entity=$1 AND d.provider_id=$2 AND d.details->'genres' ? 'Animation' AND d.details->>'original_language'='ja')")
        .bind(entity)
        .bind(tmdb)
        .fetch_one(connection)
        .await?)
}

async fn existing(
    state: &AppState,
    library: Uuid,
    kind: &str,
    section: Option<Section>,
    file: Option<String>,
    identity: TitleIdentity,
) -> Result<Plan> {
    let mut connection = state.db.acquire().await?;
    let all = folders::of_library(&mut connection, library).await?;
    let located = file.as_deref().and_then(|file| {
        let folder = folders::containing(&all, Path::new(file))?;
        folder
            .available
            .then(|| (folder.clone(), title_directory(folder, Path::new(file))))
    });
    let (folder, title_folder) = match located {
        Some(located) => located,
        None => (
            folders::destination(&mut connection, library, kind, section, None)
                .await
                .map_err(|error| anyhow::anyhow!(error.1))?,
            None,
        ),
    };
    Ok(Plan {
        library,
        kind: kind.to_owned(),
        root: PathBuf::from(folder.path),
        folder: title_folder,
        identity,
    })
}

async fn plan(state: &AppState, pending: &Pending, target: UploadTarget) -> Result<Plan> {
    match target {
        UploadTarget::Movie { movie_id } => {
            let mut connection = state.db.acquire().await?;
            let (library, title, year, ids, protected): (Uuid, String, Option<i32>, Value, bool) = sqlx::query_as("SELECT w.library_id,w.title,w.year,w.external_ids,l.protected FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE w.id=$1")
                .bind(movie_id)
                .fetch_one(&mut *connection)
                .await?;
            let file: Option<String> = sqlx::query_scalar("SELECT f.path FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=$1 AND f.available ORDER BY f.path LIMIT 1")
                .bind(movie_id)
                .fetch_optional(&mut *connection)
                .await?;
            let tmdb = external(&ids, "tmdb:movie");
            let anime = anime_title(&mut connection, "movie", tmdb.as_deref()).await?;
            drop(connection);
            existing(
                state,
                library,
                "movie",
                Section::for_title("movie", protected, anime),
                file,
                TitleIdentity {
                    title,
                    year: year.map(|year| year as u64),
                    tmdb,
                    imdb: external(&ids, "imdb:movie"),
                },
            )
            .await
        }
        UploadTarget::Series { series_id } => {
            let mut connection = state.db.acquire().await?;
            let (library, title, kind, ids, protected): (Uuid, String, String, Value, bool) = sqlx::query_as("SELECT s.library_id,s.title,s.kind,s.external_ids,l.protected FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE s.id=$1")
                .bind(series_id)
                .fetch_one(&mut *connection)
                .await?;
            let file: Option<String> = sqlx::query_scalar("SELECT f.path FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN media_files f ON f.item_id=m.item_id WHERE e.series_id=$1 AND f.available ORDER BY f.path LIMIT 1")
                .bind(series_id)
                .fetch_optional(&mut *connection)
                .await?;
            drop(connection);
            existing(
                state,
                library,
                &kind,
                Section::for_title(&kind, protected, false),
                file,
                TitleIdentity {
                    title,
                    year: None,
                    tmdb: external(&ids, "tmdb:tv"),
                    imdb: external(&ids, "imdb:tv"),
                },
            )
            .await
        }
        UploadTarget::Title {
            kind,
            tmdb_id,
            protected,
        } => {
            let integration = crate::metadata::discover::tmdb_integration(state)
                .await
                .map_err(|error| anyhow::anyhow!(error.1))?;
            let entity = if kind == "movie" { "movie" } else { "tv" };
            let source = crate::metadata::transport::fetch(
                state,
                &integration,
                &Reference {
                    entity: entity.into(),
                    id: tmdb_id.clone(),
                    locale: "en-US".into(),
                },
                if protected {
                    ContentScope::Protected
                } else {
                    ContentScope::General
                },
            )
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
            let mut connection = state.db.acquire().await?;
            let destination = destinations::resolve(
                &mut connection,
                pending.profile_id,
                &Title {
                    kind: &kind,
                    protected,
                    source: Some(&source),
                },
            )
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
            let root: String = sqlx::query_scalar("SELECT path FROM library_folders WHERE id=$1")
                .bind(destination.folder)
                .fetch_one(&mut *connection)
                .await?;
            let folder = naming::existing_folder(Path::new(&root), &tmdb_id).await?;
            Ok(Plan {
                library: destination.library,
                kind,
                root: PathBuf::from(root),
                folder,
                identity: TitleIdentity {
                    title: source.fields["title"]
                        .as_str()
                        .context("Title required")?
                        .to_owned(),
                    year: source.fields["year"].as_u64(),
                    tmdb: Some(tmdb_id),
                    imdb: external(&source.external_ids, &format!("imdb:{entity}")),
                },
            })
        }
        UploadTarget::Book { .. } => unreachable!("book uploads are filed by book::import"),
    }
}

fn episodes(pending: &Pending) -> Option<Vec<(u32, u32, Option<String>)>> {
    if let (Some(season), Some(episode)) = (pending.season, pending.episode) {
        return Some(vec![(season as u32, episode as u32, None)]);
    }
    let traits = release_name::parse(&pending.name);
    let season = traits.season.unwrap_or(1);
    (!traits.episodes.is_empty()).then(|| {
        traits
            .episodes
            .iter()
            .map(|episode| (season, *episode, None))
            .collect()
    })
}

async fn import(state: &AppState, id: Uuid) -> Result<Outcome> {
    let pending: Pending = sqlx::query_as(
        "SELECT profile_id,name,target,protected,state,season,episode FROM uploads WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    if !matches!(pending.state.as_str(), "queued" | "importing") {
        return Ok(Outcome::Imported);
    }
    sqlx::query(
        "UPDATE uploads SET state='importing',error_code=NULL,updated_at=now() WHERE id=$1",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    let source = received_file(state, id, &pending.name);
    let target: UploadTarget = serde_json::from_value(pending.target.clone())?;
    if let UploadTarget::Book { category } = target {
        return book::import(state, id, &pending, &source, category).await;
    }
    let Ok(probe) = jobs::probe(state, &source).await else {
        return Ok(Outcome::Attention("unsupported_media"));
    };
    if !imports::matches_kind(&probe, "movie") {
        return Ok(Outcome::Attention("unsupported_media"));
    }
    let plan = match plan(state, &pending, target).await {
        Ok(plan) => plan,
        Err(error) => {
            tracing::warn!(error_code = "upload_destination_unavailable", cause = %error, "Upload destination unavailable");
            return Ok(Outcome::Attention("library_folder_unavailable"));
        }
    };
    let protected: bool = sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1")
        .bind(plan.library)
        .fetch_one(&state.db)
        .await?;
    anyhow::ensure!(protected == pending.protected, "Upload protection changed");
    let episodic = matches!(plan.kind.as_str(), "series" | "anime");
    let numbered = if episodic {
        match episodes(&pending) {
            Some(numbered) => numbered,
            None => return Ok(Outcome::Attention("episode_required")),
        }
    } else {
        Vec::new()
    };
    let scheme = {
        let mut connection = state.db.acquire().await?;
        crate::naming::load(&mut connection, &plan.kind).await?
    };
    let folder = plan.folder.clone().unwrap_or_else(|| {
        scheme.folder.folder(&naming::values(
            &plan.identity,
            &FileQuality::default(),
            &[],
            false,
        ))
    });
    let directory = plan.root.join(&folder);
    let extension = source
        .extension()
        .and_then(|extension| extension.to_str())
        .context("Media extension required")?
        .to_ascii_lowercase();
    let quality = FileQuality::describe(&release_name::parse(&pending.name), &probe);
    let name = scheme.file.file(
        &naming::values(&plan.identity, &quality, &numbered, false),
        &extension,
    );
    let fingerprint = jobs::fingerprint(&source).await?;
    let name = available_name(&directory, name, &fingerprint, &HashMap::new()).await?;
    publish(
        state,
        id,
        &pending,
        &source,
        plan.library,
        &plan.root,
        directory.join(&name),
    )
    .await
}

async fn publish(
    state: &AppState,
    id: Uuid,
    pending: &Pending,
    source: &Path,
    library: Uuid,
    root: &Path,
    destination: PathBuf,
) -> Result<Outcome> {
    imports::prepare_parent(
        root,
        destination.parent().context("Invalid upload destination")?,
    )
    .await?;
    let destination_text = destination
        .to_str()
        .context("Unsupported upload destination")?
        .to_owned();
    let journal: Option<Uuid> = sqlx::query_scalar("INSERT INTO import_journal(id,library_id,source,destination,state) VALUES($1,$2,$3,$4,'approved') ON CONFLICT(destination) DO UPDATE SET updated_at=now() WHERE import_journal.source=EXCLUDED.source AND import_journal.library_id=EXCLUDED.library_id RETURNING id")
        .bind(Uuid::new_v4())
        .bind(library)
        .bind(source.to_str().context("Unsupported upload source")?)
        .bind(&destination_text)
        .fetch_optional(&state.db)
        .await?;
    let Some(journal) = journal else {
        return Ok(Outcome::Attention("destination_collision"));
    };
    imports::copy_file(state, journal).await?;
    imports::publish_library(state, library).await?;
    let item: Option<Uuid> = sqlx::query_scalar("SELECT f.item_id FROM import_journal j JOIN media_files f ON f.path=j.destination AND f.available AND f.fingerprint=j.fingerprint WHERE j.id=$1 AND j.state='published'")
        .bind(journal)
        .fetch_optional(&state.db)
        .await?;
    let Some(item) = item else {
        return Ok(Outcome::Attention("upload_not_cataloged"));
    };
    sqlx::query("UPDATE uploads SET state='imported',error_code=NULL,library_id=$2,item_id=$3,destination=$4,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(library)
        .bind(item)
        .bind(&destination_text)
        .execute(&state.db)
        .await?;
    remove(state, id, &pending.name).await;
    Ok(Outcome::Imported)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(path: &str) -> Folder {
        Folder {
            id: Uuid::nil(),
            library_id: Uuid::nil(),
            kind: "movie".into(),
            path: path.into(),
            available: true,
            section: None,
            root: None,
        }
    }

    #[test]
    fn uploads_join_the_folder_of_the_existing_title() {
        let movies = folder("/media/Movies/TV");
        assert_eq!(
            title_directory(
                &movies,
                Path::new("/media/Movies/TV/Alien (1979) [tmdbid=348]/Alien.mkv")
            )
            .as_deref(),
            Some("Alien (1979) [tmdbid=348]")
        );
        assert_eq!(
            title_directory(
                &movies,
                Path::new("/media/Movies/TV/Alien (1979)/Featurettes/Making of.mkv")
            )
            .as_deref(),
            Some("Alien (1979)")
        );
        assert_eq!(
            title_directory(&movies, Path::new("/media/Movies/TV/loose.mkv")),
            None
        );
    }

    fn pending(name: &str) -> Pending {
        Pending {
            profile_id: Uuid::nil(),
            name: name.into(),
            target: Value::Null,
            protected: false,
            state: "queued".into(),
            season: None,
            episode: None,
        }
    }

    #[test]
    fn episode_numbers_come_from_the_file_name_or_the_answer() {
        assert_eq!(
            episodes(&pending("Show.S02E03.1080p.WEB-DL.mkv")),
            Some(vec![(2, 3, None)])
        );
        assert_eq!(episodes(&pending("Holiday Video.mkv")), None);
        let mut answered = pending("Holiday Video.mkv");
        answered.season = Some(0);
        answered.episode = Some(4);
        assert_eq!(episodes(&answered), Some(vec![(0, 4, None)]));
    }
}
