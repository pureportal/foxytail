use super::{fixtures, *};

pub(super) async fn verify(state: &AppState, identity: &auth::Identity, root: &std::path::Path) {
    eprintln!(
        "Catalog coverage: complete exact music edition across discs and recording identities"
    );
    let directory = root.join("music");
    tokio::fs::create_dir_all(&directory).await.unwrap();
    let release = "00000000-0000-4000-8000-000000000020";
    let recording = "00000000-0000-4000-8000-000000000030";
    let second = "00000000-0000-4000-8000-000000000031";
    fixtures::media(
        state,
        &directory.join("first.flac"),
        &[
            ("TITLE", "First"),
            ("ALBUM", "Catalog album"),
            ("ARTIST", "Catalog artist"),
            ("MUSICBRAINZ_ALBUMID", release),
            ("MUSICBRAINZ_TRACKID", recording),
            ("DISCNUMBER", "1/2"),
            ("TRACKNUMBER", "1/1"),
        ],
    )
    .await;
    let library = fixtures::library(state, &directory, "music").await;
    jobs::scan_library(state, library).await.unwrap();
    let patch = fixtures::source(
        "musicbrainz",
        "release",
        release,
        json!({"title":"Catalog album","tracklist":[{"disc":1,"position":1,"recording_id":recording},{"disc":2,"position":1,"recording_id":second}]}),
    );
    let input = creation::ResolvedRequest {
        title: "Catalog album".into(),
        kind: "music".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(patch),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    let created = creation::create(state, identity, &input).await.unwrap();
    assert_eq!(created.status, "monitoring");
    assert_eq!(
        fixtures::status(state, created.id).await.1.as_deref(),
        Some("media_pending")
    );
    fixtures::media(
        state,
        &directory.join("second.flac"),
        &[
            ("TITLE", "Second"),
            ("ALBUM", "Catalog album"),
            ("ARTIST", "Catalog artist"),
            ("MUSICBRAINZ_ALBUMID", release),
            ("MUSICBRAINZ_TRACKID", second),
            ("DISCNUMBER", "2/2"),
            ("TRACKNUMBER", "1/1"),
        ],
    )
    .await;
    jobs::scan_library(state, library).await.unwrap();
    super::super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, created.id).await.0, "available");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_items WHERE request_id=$1")
            .bind(created.id)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        2
    );
    sqlx::query("UPDATE music_recordings SET external_id=$1 WHERE external_id=$2")
        .bind(Uuid::new_v4())
        .bind(second.parse::<Uuid>().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    assert_eq!(
        fixtures::status(state, created.id).await.0,
        "needs_attention"
    );
    let mut group = input.source.unwrap();
    group.reference.entity = "release-group".into();
    group.reference.id = "00000000-0000-4000-8000-000000000099".into();
    group.fields = json!({"title":"Unresolved group"});
    let unresolved = creation::ResolvedRequest {
        title: "Unresolved group".into(),
        source: Some(group),
        ..input
    };
    assert_eq!(
        creation::create(state, identity, &unresolved)
            .await
            .unwrap()
            .status,
        "monitoring"
    );
}
