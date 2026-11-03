use super::*;
use crate::{artwork::writer::Writer, config::Config};
use futures_util::FutureExt;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn interrupted_writes_reuse_complete_files_and_replace_partial_or_missing_files() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let images = tempfile::tempdir().unwrap();
    config.artwork_root = images.path().join("images");
    let state = crate::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let library = Uuid::new_v4();
        let bytes = b"complete rendered artwork bytes";
        let source = root.path().join("poster.jpg");
        tokio::fs::write(&source, bytes).await.unwrap();
        let fingerprint = hex::encode(Sha256::digest(bytes));
        let destination = path(&state, library, &fingerprint);
        assert!(destination.starts_with(images.path()));
        assert!(!destination.starts_with(root.path()));
        tokio::fs::create_dir_all(directory(&state, library)).await.unwrap();
        tokio::fs::write(&destination, bytes).await.unwrap();
        sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height) VALUES($1,$2,$3,500,750)")
            .bind(library)
            .bind(&fingerprint)
            .bind(bytes.len() as i64)
            .execute(&state.db)
            .await
            .unwrap();
        let writer = Writer::acquire(&state).await.unwrap();
        for interrupted in [None, Some(true), Some(false)] {
            if let Some(partial) = interrupted {
                sqlx::query("UPDATE artwork_blobs SET ready=false WHERE library_id=$1 AND fingerprint=$2")
                    .bind(library)
                    .bind(&fingerprint)
                    .execute(&state.db)
                    .await
                    .unwrap();
                if partial {
                    tokio::fs::write(&destination, b"partial").await.unwrap();
                } else {
                    tokio::fs::remove_file(&destination).await.unwrap();
                }
            }
            let blob = store(&state, library, Rendered { bytes: bytes.to_vec(), width: 500, height: 750 })
                .await
                .unwrap();
            assert_eq!(blob.fingerprint, fingerprint);
            assert_eq!(read(&state, &blob).await.unwrap(), bytes);
            let ready: bool = sqlx::query_scalar("SELECT ready FROM artwork_blobs WHERE library_id=$1 AND fingerprint=$2")
                .bind(library)
                .bind(&fingerprint)
                .fetch_one(&state.db)
                .await
                .unwrap();
            assert!(ready);
            let used: i64 = sqlx::query_scalar("SELECT used_bytes FROM artwork_storage WHERE id")
                .fetch_one(&state.db)
                .await
                .unwrap();
            assert_eq!(used, bytes.len() as i64);
        }
        cleanup::collect(&state, library, None).await.unwrap();
        assert!(!destination.exists());
        assert_eq!(tokio::fs::read(&source).await.unwrap(), bytes);
        assert!(!root.path().join("artwork").exists());
        writer.release().await.unwrap();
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
