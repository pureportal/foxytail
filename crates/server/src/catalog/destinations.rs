use super::{
    folders::{self, Folder},
    sections::{self, Section},
};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
};
use axum::http::StatusCode;
use sqlx::PgConnection;
use std::path::Path;
use uuid::Uuid;

pub(crate) struct Destination {
    pub library: Uuid,
    pub folder: Uuid,
}

pub(crate) struct Title<'a> {
    pub kind: &'a str,
    pub protected: bool,
    pub source: Option<&'a Patch>,
}

impl Title<'_> {
    pub fn section(&self) -> Option<Section> {
        Section::for_title(
            self.kind,
            self.protected,
            self.source.is_some_and(sections::anime),
        )
    }
}

async fn candidates(
    connection: &mut PgConnection,
    profile: Uuid,
    protected: bool,
) -> sqlx::Result<Vec<Folder>> {
    sqlx::query_as("SELECT f.id,f.library_id,f.kind,f.path,f.available,f.section,f.root FROM library_folders f JOIN libraries l ON l.id=f.library_id WHERE f.available AND l.available AND l.managed AND l.protected=$1 AND (NOT l.protected OR EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$2)) ORDER BY f.section IS NULL,f.created_at,f.id")
        .bind(protected)
        .bind(profile)
        .fetch_all(connection)
        .await
}

fn score(free: u64, total: u64, strategy: &str) -> f64 {
    if strategy == "free_space" || total == 0 {
        free as f64
    } else {
        free as f64 / total as f64
    }
}

pub(crate) async fn resolve(
    connection: &mut PgConnection,
    profile: Uuid,
    title: &Title<'_>,
) -> ApiResult<Destination> {
    let section = title.section();
    let all = candidates(connection, profile, title.protected).await?;
    let sectioned = all
        .iter()
        .any(|folder| folder.section().is_some() && folder.accepts(title.kind, section));
    let accepting: Vec<Folder> = all
        .into_iter()
        .filter(|folder| folder.section().is_some() == sectioned)
        .filter(|folder| folder.accepts(title.kind, section))
        .collect();
    if let Some(source) = title.source {
        let mut libraries: Vec<Uuid> = accepting.iter().map(|folder| folder.library_id).collect();
        libraries.dedup();
        for library in libraries {
            if let Some(folder) =
                folders::holding(connection, library, title.kind, section, source).await?
                && let Some(found) = accepting.iter().find(|entry| entry.id == folder)
            {
                return Ok(Destination {
                    library: found.library_id,
                    folder: found.id,
                });
            }
        }
    }
    let strategy: String = sqlx::query_scalar("SELECT strategy FROM storage_balance WHERE id")
        .fetch_one(&mut *connection)
        .await?;
    let mut best: Option<(f64, &Folder)> = None;
    for folder in &accepting {
        let Ok(usage) = crate::media::disk::usage(Path::new(&folder.path)).await else {
            continue;
        };
        let value = score(usage.available, usage.total, &strategy);
        if best.as_ref().is_none_or(|(most, _)| value > *most) {
            best = Some((value, folder));
        }
    }
    best.map(|(_, folder)| Destination {
        library: folder.library_id,
        folder: folder.id,
    })
    .ok_or(ApiError(StatusCode::CONFLICT, "library_folder_unavailable"))
}

pub(crate) async fn for_request(
    connection: &mut PgConnection,
    profile: Uuid,
    request: Uuid,
) -> ApiResult<Destination> {
    let (kind, protected, source): (String, bool, Option<serde_json::Value>) =
        sqlx::query_as("SELECT kind,protected,source_metadata FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    let source = source.and_then(|source| serde_json::from_value::<Patch>(source).ok());
    resolve(
        connection,
        profile,
        &Title {
            kind: &kind,
            protected,
            source: source.as_ref(),
        },
    )
    .await
}
