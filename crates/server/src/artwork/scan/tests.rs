use super::*;
use crate::config::Config;
use futures_util::FutureExt;
use std::time::Duration;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn media_scans_release_the_writer_between_artwork_updates() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    config.artwork_root = root.path().join("artwork");
    config.library_roots.clear();
    let state = crate::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let scan = Scan::begin(&state, Uuid::new_v4()).await.unwrap();
        let concurrent = tokio::time::timeout(Duration::from_secs(5), Writer::acquire(&state))
            .await
            .expect("A scan must allow other artwork operations between files")
            .unwrap();
        let images = source::Images::new(Vec::new());
        let probe = serde_json::json!({"streams":[]});
        let path = root.path().join("Movie.mkv");
        tokio::time::timeout(
            Duration::from_secs(5),
            scan.refresh(
                &state,
                Uuid::new_v4(),
                root.path(),
                source::Media {
                    path: &path,
                    probe: &probe,
                    revision: "unchanged",
                },
                &images,
            ),
        )
        .await
        .expect("A file without local artwork must not wait for another artwork writer")
        .unwrap();
        concurrent.release().await.unwrap();
    })
    .catch_unwind()
    .await;
    let cleanup = sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await;
    state.db.close().await;
    cleanup.unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
