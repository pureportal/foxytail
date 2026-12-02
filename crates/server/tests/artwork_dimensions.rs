use futures_util::FutureExt;
use media_server::{config::Config, security};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn artwork_cache_accepts_landscape_images_and_enforces_dimensions() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Artwork dimensions') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
            .bind(library)
            .bind(root.path().to_string_lossy().to_string())
            .execute(&state.db)
            .await
            .unwrap();
        for (width, height) in [(512, 768), (780, 439), (780, 768)] {
            sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height) VALUES($1,$2,100,$3,$4)")
                .bind(library)
                .bind(security::digest(&format!("{width}:{height}")))
                .bind(width)
                .bind(height)
                .execute(&state.db)
                .await
                .unwrap();
        }
        for (width, height) in [(781, 439), (780, 769), (0, 439), (780, 0)] {
            let error = sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height) VALUES($1,$2,100,$3,$4)")
                .bind(library)
                .bind(security::digest(&format!("{width}:{height}")))
                .bind(width)
                .bind(height)
                .execute(&state.db)
                .await
                .unwrap_err();
            assert_eq!(error.as_database_error().unwrap().code().as_deref(), Some("23514"));
        }
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM artwork_blobs WHERE library_id=$1")
            .bind(library)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(count, 3);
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
