use crate::pairing::{self, Actor, Fixture};
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) struct Catalog {
    pub(crate) library: Uuid,
    pub(crate) item: Uuid,
    pub(crate) artist: Uuid,
    pub(crate) release: Uuid,
    pub(crate) file: std::path::PathBuf,
    pub(crate) fingerprint: String,
}

pub(crate) async fn catalog(fixture: &Fixture, actor: &Actor) -> Catalog {
    let library_root = fixture
        .state
        .config
        .data_root
        .join(Uuid::new_v4().to_string());
    let root = library_root.join("Music");
    tokio::fs::create_dir_all(&root).await.unwrap();
    let file = root.join("Track.flac");
    let mut command = tokio::process::Command::new(&fixture.state.config.ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "flac",
    ]);
    for (field, value) in [
        ("TITLE", "Track"),
        ("ARTIST", "Original artist"),
        ("ALBUMARTIST", "Original artist"),
        (
            "MUSICBRAINZ_ARTISTID",
            "00000000-0000-4000-8000-000000000080",
        ),
        (
            "MUSICBRAINZ_ALBUMARTISTID",
            "00000000-0000-4000-8000-000000000080",
        ),
        (
            "MUSICBRAINZ_ALBUMID",
            "00000000-0000-4000-8000-000000000081",
        ),
        ("ALBUM", "Original album"),
        ("EDITION", "First edition"),
        ("LABEL", "Original label"),
        ("DATE", "2026"),
    ] {
        command.arg("-metadata").arg(format!("{field}={value}"));
    }
    assert!(command.arg(&file).status().await.unwrap().success());
    let fingerprint = media_server::jobs::fingerprint(&file).await.unwrap();
    let library = pairing::response_json(
        fixture
            .request(
                Method::POST,
                "/api/v1/libraries",
                Some(&actor.token),
                json!({"name":"Music","roots":[{"folder":library_root}]}),
            )
            .await,
        200,
    )
    .await;
    let library: Uuid = library["id"].as_str().unwrap().parse().unwrap();
    media_server::jobs::scan_library(&fixture.state, library)
        .await
        .unwrap();
    let (item, artist, release) = sqlx::query_as("SELECT t.item_id,c.artist_id,t.release_id FROM music_tracks t JOIN music_credits c ON c.item_id=t.item_id WHERE t.library_id=$1 ORDER BY c.role LIMIT 1")
        .bind(library).fetch_one(&fixture.state.db).await.unwrap();
    Catalog {
        library,
        item,
        artist,
        release,
        file,
        fingerprint,
    }
}

pub(crate) async fn inspect(fixture: &Fixture, actor: &Actor, kind: &str, id: Uuid) -> Value {
    pairing::response_json(
        fixture
            .request(
                Method::GET,
                &format!("/api/v1/music-entities/{id}/metadata?kind={kind}"),
                Some(&actor.token),
                Value::Null,
            )
            .await,
        200,
    )
    .await
}

pub(crate) async fn edit(
    fixture: &Fixture,
    actor: &Actor,
    kind: &str,
    id: Uuid,
    revision: i64,
    overrides: Value,
) -> Value {
    pairing::response_json(
        fixture
            .request(
                Method::PATCH,
                &format!("/api/v1/music-entities/{id}/metadata?kind={kind}"),
                Some(&actor.token),
                json!({"revision":revision,"overrides":overrides}),
            )
            .await,
        200,
    )
    .await
}
