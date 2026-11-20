use super::sections::Section;
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
    requests::coverage::identities,
};
use axum::http::StatusCode;
use sqlx::PgConnection;
use std::{collections::HashMap, path::Path};
use uuid::Uuid;

pub const KINDS: [&str; 9] = [
    "movie", "series", "anime", "music", "adult", "book", "children", "comic", "manga",
];

#[derive(Clone, sqlx::FromRow)]
pub struct Folder {
    pub id: Uuid,
    pub library_id: Uuid,
    pub kind: String,
    pub path: String,
    pub available: bool,
    pub section: Option<String>,
    pub root: Option<String>,
}

impl Folder {
    pub fn section(&self) -> Option<Section> {
        self.section.as_deref().and_then(Section::parse)
    }

    pub fn accepts(&self, kind: &str, wanted: Option<Section>) -> bool {
        match (self.section(), wanted) {
            (Some(section), Some(wanted)) => section == wanted,
            (Some(section), None) => section.accepts(kind),
            (None, _) => self.kind == kind,
        }
    }
}

pub async fn of_library(connection: &mut PgConnection, library: Uuid) -> sqlx::Result<Vec<Folder>> {
    sqlx::query_as("SELECT id,library_id,kind,path,available,section,root FROM library_folders WHERE library_id=$1 ORDER BY created_at,id")
        .bind(library)
        .fetch_all(connection)
        .await
}

pub fn containing<'a>(folders: &'a [Folder], path: &Path) -> Option<&'a Folder> {
    folders
        .iter()
        .filter(|folder| contains(Path::new(&folder.path), path))
        .max_by_key(|folder| folder.path.len())
}

pub fn contains(folder: &Path, path: &Path) -> bool {
    #[cfg(windows)]
    {
        let normalize = |path: &Path| {
            let text = path.to_string_lossy().replace('/', "\\").to_lowercase();
            std::path::PathBuf::from(text.strip_prefix("\\\\?\\").unwrap_or(&text))
        };
        normalize(path).starts_with(normalize(folder))
    }
    #[cfg(not(windows))]
    {
        path.starts_with(folder)
    }
}

pub async fn destination(
    connection: &mut PgConnection,
    library: Uuid,
    kind: &str,
    section: Option<Section>,
    requested: Option<Uuid>,
) -> ApiResult<Folder> {
    let folders: Vec<Folder> = of_library(connection, library)
        .await?
        .into_iter()
        .filter(|folder| folder.accepts(kind, section))
        .collect();
    if let Some(requested) = requested {
        return folders
            .into_iter()
            .find(|folder| folder.id == requested)
            .filter(|folder| folder.available)
            .ok_or(ApiError(StatusCode::CONFLICT, "library_folder_unavailable"));
    }
    let mut best: Option<(u64, Folder)> = None;
    for folder in folders.into_iter().filter(|folder| folder.available) {
        let Ok(available) = crate::media::disk::available(Path::new(&folder.path)).await else {
            continue;
        };
        if best.as_ref().is_none_or(|(most, _)| available > *most) {
            best = Some((available, folder));
        }
    }
    best.map(|(_, folder)| folder)
        .ok_or(ApiError(StatusCode::CONFLICT, "library_folder_unavailable"))
}

const IMPORT_RESERVE_BYTES: u64 = 1 << 30;

pub async fn with_room(
    connection: &mut PgConnection,
    library: Uuid,
    kind: &str,
    section: Option<Section>,
    preferred: Option<Uuid>,
    needed: u64,
) -> ApiResult<Folder> {
    let folders: Vec<Folder> = of_library(connection, library)
        .await?
        .into_iter()
        .filter(|folder| folder.available && folder.accepts(kind, section))
        .collect();
    let required = needed.saturating_add(IMPORT_RESERVE_BYTES);
    let mut roomiest: Option<(u64, Folder)> = None;
    for folder in folders {
        let Ok(available) = crate::media::disk::available(Path::new(&folder.path)).await else {
            continue;
        };
        if Some(folder.id) == preferred && available >= required {
            return Ok(folder);
        }
        if roomiest.as_ref().is_none_or(|(most, _)| available > *most) {
            roomiest = Some((available, folder));
        }
    }
    match roomiest {
        Some((available, folder)) if available >= required => Ok(folder),
        Some(_) => Err(ApiError(StatusCode::CONFLICT, "import_storage_full")),
        None => Err(ApiError(StatusCode::CONFLICT, "library_folder_unavailable")),
    }
}

pub async fn holding(
    connection: &mut PgConnection,
    library: Uuid,
    kind: &str,
    section: Option<Section>,
    title: &Patch,
) -> sqlx::Result<Option<Uuid>> {
    let Some(ids) = identities::matching(title, &["movie", "tv", "anime"]) else {
        return Ok(None);
    };
    let paths: Vec<String> = sqlx::query_scalar(r#"
        WITH expected(namespace,external_id) AS (SELECT * FROM unnest($3::text[],$4::text[]))
        SELECT f.path FROM media_files f JOIN items i ON i.id=f.item_id
        WHERE i.library_id=$1 AND i.kind=$2 AND f.available AND (
            EXISTS(SELECT 1 FROM movie_items m JOIN movie_identifiers known ON known.movie_id=m.movie_id JOIN expected USING(namespace,external_id) WHERE m.item_id=i.id)
            OR EXISTS(SELECT 1 FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id JOIN tv_identifiers known ON known.series_id=e.series_id JOIN expected USING(namespace,external_id) WHERE m.item_id=i.id))
        LIMIT 2000
    "#)
    .bind(library)
    .bind(kind)
    .bind(&ids.namespaces)
    .bind(&ids.values)
    .fetch_all(&mut *connection)
    .await?;
    let folders: Vec<Folder> = of_library(connection, library)
        .await?
        .into_iter()
        .filter(|folder| folder.accepts(kind, section) && folder.available)
        .collect();
    let mut counts: HashMap<Uuid, usize> = HashMap::new();
    for path in &paths {
        if let Some(folder) = containing(&folders, Path::new(path)) {
            *counts.entry(folder.id).or_default() += 1;
        }
    }
    Ok(counts
        .into_iter()
        .max_by_key(|(id, count)| (*count, std::cmp::Reverse(*id)))
        .map(|(id, _)| id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(path: &str) -> Folder {
        Folder {
            id: Uuid::new_v4(),
            library_id: Uuid::nil(),
            kind: "movie".into(),
            path: path.into(),
            available: true,
            section: None,
            root: None,
        }
    }

    #[test]
    fn containing_prefers_the_deepest_folder_and_matches_whole_components() {
        let folders = [
            folder("/media/anime"),
            folder("/media/anime/movies"),
            folder("/media/series"),
        ];
        assert_eq!(
            containing(
                &folders,
                Path::new("/media/anime/movies/Film (2020)/film.mkv")
            )
            .map(|f| f.path.as_str()),
            Some("/media/anime/movies")
        );
        assert_eq!(
            containing(&folders, Path::new("/media/anime/Show/S01E01.mkv"))
                .map(|f| f.path.as_str()),
            Some("/media/anime")
        );
        assert!(containing(&folders, Path::new("/media/series-extra/file.mkv")).is_none());
    }
}
