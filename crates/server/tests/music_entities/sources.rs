use super::*;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real FFmpeg in an isolated schema"]
async fn conflicting_sources_have_stable_projections_revisions_and_nonempty_field_selection() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let actor = fixture.actor("editor", true, true).await;
        let catalog = catalog(&fixture, &actor).await;
        let second = catalog.file.parent().unwrap().join("Second.flac");
        tokio::fs::copy(&catalog.file, &second).await.unwrap();
        media_server::jobs::scan_library(&fixture.state, catalog.library)
            .await
            .unwrap();
        let items: Vec<Uuid> = sqlx::query_scalar(
            "SELECT item_id FROM music_tracks WHERE library_id=$1 ORDER BY item_id",
        )
        .bind(catalog.library)
        .fetch_all(&fixture.state.db)
        .await
        .unwrap();
        assert_eq!(items.len(), 2);
        for (index, item) in items.iter().enumerate() {
            let mut fields: Value = sqlx::query_scalar("SELECT metadata FROM items WHERE id=$1")
                .bind(item)
                .fetch_one(&fixture.state.db)
                .await
                .unwrap();
            fields["label"] = if index == 0 {
                Value::Null
            } else {
                json!("Retained label")
            };
            if index == 1 {
                fields["album"] = json!("Conflicting album");
                fields["artist"] = json!("Credited alias");
            }
            let mut tx = fixture.state.db.begin().await.unwrap();
            media_server::metadata::edit(&mut tx, *item, "Track".into(), fields, None, vec![])
                .await
                .unwrap();
            tx.commit().await.unwrap();
        }
        let release = inspect(&fixture, &actor, "release", catalog.release).await;
        let artist = inspect(&fixture, &actor, "artist", catalog.artist).await;
        assert_eq!(release["source_fields"]["label"], "Retained label");
        assert_eq!(release["fields"]["title"], "Original album");
        assert_eq!(artist["fields"]["name"], "Original artist");
        let group: Uuid = sqlx::query_scalar("SELECT group_id FROM music_releases WHERE id=$1")
            .bind(catalog.release)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        for _ in 0..3 {
            for item in items.iter().rev() {
                let mut tx = fixture.state.db.begin().await.unwrap();
                media_server::music::index::sync(&mut tx, *item)
                    .await
                    .unwrap();
                tx.commit().await.unwrap();
            }
            assert_eq!(
                inspect(&fixture, &actor, "release", catalog.release).await,
                release
            );
            assert_eq!(
                inspect(&fixture, &actor, "artist", catalog.artist).await,
                artist
            );
            assert_eq!(
                sqlx::query_scalar::<_, Uuid>("SELECT group_id FROM music_releases WHERE id=$1")
                    .bind(catalog.release)
                    .fetch_one(&fixture.state.db)
                    .await
                    .unwrap(),
                group
            );
        }
        let source: String = sqlx::query_scalar("SELECT path FROM media_files WHERE item_id=$1")
            .bind(items[0])
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        let moved = fixture.state.config.data_root.join("unavailable.flac");
        tokio::fs::rename(&source, &moved).await.unwrap();
        media_server::jobs::scan_library(&fixture.state, catalog.library)
            .await
            .unwrap();
        let unavailable = inspect(&fixture, &actor, "release", catalog.release).await;
        assert_eq!(unavailable["fields"]["title"], "Conflicting album");
        assert_eq!(unavailable["fields"]["label"], "Retained label");
        assert_eq!(
            media_server::jobs::fingerprint(&moved).await.unwrap(),
            catalog.fingerprint
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
