use super::{fixtures, *};
use std::path::Path as FilePath;

const GROUP: &str = "00000000-0000-4000-8000-000000000100";
const FIRST: &str = "00000000-0000-4000-8000-000000000101";
const SECOND: &str = "00000000-0000-4000-8000-000000000102";
const RECORDING: &str = "00000000-0000-4000-8000-000000000103";

async fn track(state: &AppState, file: &FilePath, release: &str, position: &str, recording: &str) {
    fixtures::media(
        state,
        file,
        &[
            ("TITLE", file.file_stem().unwrap().to_str().unwrap()),
            ("ALBUM", "Group catalog album"),
            ("ARTIST", "Group artist"),
            ("MUSICBRAINZ_RELEASEGROUPID", GROUP),
            ("MUSICBRAINZ_ALBUMID", release),
            ("MUSICBRAINZ_TRACKID", recording),
            ("DISCNUMBER", "1/1"),
            ("TRACKNUMBER", position),
        ],
    )
    .await;
}

async fn scan(state: &AppState, library: Uuid) {
    jobs::scan_library(state, library).await.unwrap();
    super::super::library(state, library).await.unwrap();
}

pub(super) async fn verify(state: &AppState, identity: &auth::Identity, root: &FilePath) {
    eprintln!("Catalog coverage: release groups preserve editions, versions and import receipts");
    let first = root.join("group-first");
    let second = root.join("group-second");
    tokio::fs::create_dir_all(&first).await.unwrap();
    tokio::fs::create_dir_all(&second).await.unwrap();
    track(
        state,
        &first.join("edition-a.flac"),
        FIRST,
        "1/2",
        RECORDING,
    )
    .await;
    track(
        state,
        &first.join("edition-b-second.flac"),
        SECOND,
        "2/2",
        RECORDING,
    )
    .await;
    track(
        state,
        &first.join("unknown-edition.flac"),
        "",
        "1/1",
        RECORDING,
    )
    .await;
    let library = fixtures::library(state, &first, "music").await;
    jobs::scan_library(state, library).await.unwrap();
    let input = creation::ResolvedRequest {
        title: "Group catalog album".into(),
        kind: "music".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(fixtures::source(
            "musicbrainz",
            "release-group",
            GROUP,
            json!({"title":"Group catalog album"}),
        )),
        episodes: Vec::new(),
        languages: Vec::new(),
    };
    let request = creation::create(state, identity, &input).await.unwrap();
    assert_eq!(request.status, "monitoring");
    assert_eq!(
        fixtures::status(state, request.id).await.1.as_deref(),
        Some("media_pending")
    );
    let missing = second.join("edition-b-first.flac");
    track(state, &missing, SECOND, "1/2", RECORDING).await;
    let other_library = fixtures::library(state, &second, "music").await;
    scan(state, other_library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    let alternate = second.join("edition-b-second-copy.flac");
    track(state, &alternate, SECOND, "2/2", RECORDING).await;
    scan(state, other_library).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_items WHERE request_id=$1")
            .bind(request.id)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        3
    );
    let first_complete = first.join("edition-a-second.flac");
    track(state, &first_complete, FIRST, "2/2", RECORDING).await;
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_items WHERE request_id=$1")
            .bind(request.id)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        2
    );
    tokio::fs::remove_file(&first_complete).await.unwrap();
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    tokio::fs::rename(&missing, missing.with_extension("hidden"))
        .await
        .unwrap();
    scan(state, other_library).await;
    assert_eq!(
        fixtures::status(state, request.id).await.0,
        "needs_attention"
    );
    tokio::fs::rename(missing.with_extension("hidden"), &missing)
        .await
        .unwrap();
    scan(state, other_library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    let conflicting = second.join("conflicting.flac");
    track(state, &conflicting, SECOND, "1/3", RECORDING).await;
    scan(state, other_library).await;
    assert_eq!(
        fixtures::status(state, request.id).await.0,
        "needs_attention"
    );
    tokio::fs::rename(&conflicting, conflicting.with_extension("hidden"))
        .await
        .unwrap();
    scan(state, other_library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    track(
        state,
        &conflicting,
        SECOND,
        "1/2",
        "00000000-0000-4000-8000-000000000104",
    )
    .await;
    scan(state, other_library).await;
    assert_eq!(
        fixtures::status(state, request.id).await.0,
        "needs_attention"
    );
    tokio::fs::remove_file(&conflicting).await.unwrap();
    scan(state, other_library).await;
    assert_eq!(fixtures::status(state, request.id).await.0, "available");
    tokio::fs::rename(&missing, missing.with_extension("hidden"))
        .await
        .unwrap();
    scan(state, other_library).await;
    verify_receipts(state, request.id, root).await;
}

async fn verify_receipts(state: &AppState, request: Uuid, root: &FilePath) {
    let directory = root.join("reviewed-group");
    tokio::fs::create_dir_all(&directory).await.unwrap();
    let first = directory.join("first.flac");
    let second = directory.join("second.flac");
    for file in [&first, &second] {
        fixtures::media(state, file, &[("TITLE", "Reviewed track")]).await;
    }
    let library = fixtures::library(state, &directory, "music").await;
    sqlx::query("UPDATE libraries SET managed=true WHERE id=$1")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    let acquisition = Uuid::new_v4();
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'sabnzbd','Receipt authority','https://localhost:9',$2)")
        .bind(integration).bind(crate::security::encrypt(&crate::security::token(), &state.config.master_key).unwrap()).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status,library_id,details) VALUES($1,$2,$3,$1::text,'imported',$4,$5)")
        .bind(acquisition).bind(request).bind(integration).bind(library)
        .bind(json!({"import_selection":[{"file_index":0},{"file_index":1}],"import_confirmation":{"identity_confirmed":true}})).execute(&state.db).await.unwrap();
    for file in [&first, &second] {
        let (path, fingerprint): (String, String) = sqlx::query_as("SELECT f.path,f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.path LIKE $2")
            .bind(library).bind(format!("%{}",file.file_name().unwrap().to_str().unwrap())).fetch_one(&state.db).await.unwrap();
        sqlx::query("INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,fingerprint,state) VALUES($1,$2,$3,$4,$4,$5,'published')")
            .bind(Uuid::new_v4()).bind(acquisition).bind(library).bind(path).bind(fingerprint).execute(&state.db).await.unwrap();
    }
    super::super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, request).await.0, "available");
    tokio::fs::rename(&first, first.with_extension("hidden"))
        .await
        .unwrap();
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request).await.0, "needs_attention");
    tokio::fs::rename(&second, second.with_extension("hidden"))
        .await
        .unwrap();
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request).await.0, "needs_attention");
    tokio::fs::rename(first.with_extension("hidden"), &first)
        .await
        .unwrap();
    tokio::fs::rename(second.with_extension("hidden"), &second)
        .await
        .unwrap();
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request).await.0, "available");
    let item: Uuid = sqlx::query_scalar("SELECT f.item_id FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.path LIKE '%first.flac'")
        .bind(library).fetch_one(&state.db).await.unwrap();
    sqlx::query("DELETE FROM items WHERE id=$1")
        .bind(item)
        .execute(&state.db)
        .await
        .unwrap();
    super::super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, request).await.0, "needs_attention");
    scan(state, library).await;
    assert_eq!(fixtures::status(state, request).await.0, "available");
    sqlx::query("UPDATE items SET metadata=metadata || jsonb_build_object('musicbrainz_releasegroupid',$2::text) WHERE id IN(SELECT f.item_id FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.path LIKE '%first.flac')")
        .bind(library).bind(Uuid::new_v4().to_string()).execute(&state.db).await.unwrap();
    super::super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, request).await.0, "needs_attention");
    sqlx::query(
        "UPDATE items SET metadata=metadata-'musicbrainz_releasegroupid' WHERE library_id=$1",
    )
    .bind(library)
    .execute(&state.db)
    .await
    .unwrap();
    super::super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, request).await.0, "available");
    sqlx::query("DELETE FROM import_journal WHERE acquisition_id=$1")
        .bind(acquisition)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("DELETE FROM acquisitions WHERE id=$1")
        .bind(acquisition)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("DELETE FROM integrations WHERE id=$1")
        .bind(integration)
        .execute(&state.db)
        .await
        .unwrap();
}
