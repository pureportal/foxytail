use crate::{
    AppState, jobs,
    metadata::providers::{Patch, Reference},
};
use serde_json::Value;
use std::path::Path;
use uuid::Uuid;

pub(super) async fn library(state: &AppState, root: &Path, kind: &str) -> Uuid {
    let root = tokio::fs::canonicalize(root).await.unwrap();
    let id = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$2) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$2,$3,(CASE $2 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$3 FROM library")
        .bind(id)
        .bind(kind)
        .bind(root.to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    id
}

pub(super) async fn media(state: &AppState, path: &Path, tags: &[(&str, &str)]) {
    let mut command = tokio::process::Command::new(&state.config.ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
    ]);
    if path.extension().unwrap() == "flac" {
        command.args(["sine=frequency=440:duration=0.2", "-c:a", "flac"]);
    } else {
        command.args([
            "testsrc2=size=160x90:rate=10:duration=0.2",
            "-c:v",
            "libx264",
            "-threads",
            "1",
            "-pix_fmt",
            "yuv420p",
        ]);
    }
    for (key, value) in tags {
        command.arg("-metadata").arg(format!("{key}={value}"));
    }
    assert!(command.arg(path).status().await.unwrap().success());
    assert!(jobs::fingerprint(path).await.is_ok());
}

pub(super) fn source(provider: &str, entity: &str, id: &str, fields: Value) -> Patch {
    Patch {
        provider: provider.into(),
        reference: Reference {
            entity: entity.into(),
            id: id.into(),
            locale: "en-US".into(),
        },
        fields,
        external_ids: serde_json::json!({format!("{provider}:{entity}"):{"entity":entity,"id":id}}),
        aliases: Vec::new(),
        fetched_at: chrono::Utc::now(),
        attribution: "Catalog test".into(),
    }
}

pub(super) async fn status(state: &AppState, request: Uuid) -> (String, Option<String>) {
    sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1")
        .bind(request)
        .fetch_one(&state.db)
        .await
        .unwrap()
}
