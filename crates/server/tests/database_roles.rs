use futures_util::FutureExt;
use media_server::config::Config;
use sha2::{Digest, Sha384};
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and temporary database roles and schema"]
async fn precreated_schema_migrates_without_database_creation_privileges() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    let schema = format!("roles_{}", Uuid::new_v4().simple());
    let migrator = format!("ft_m_{}", Uuid::new_v4().simple());
    let runtime = format!("ft_a_{}", Uuid::new_v4().simple());
    let password = Uuid::new_v4().simple().to_string();
    let administrator = PgPoolOptions::new()
        .max_connections(1)
        .connect_with(config.database.clone())
        .await
        .unwrap();
    for role in [&migrator, &runtime] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "CREATE ROLE {role} LOGIN PASSWORD '{password}'"
        )))
        .execute(&administrator)
        .await
        .unwrap();
    }
    let outcome = std::panic::AssertUnwindSafe(async {
        sqlx::query("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public").execute(&administrator).await.unwrap();
        for sql in [
            format!("CREATE SCHEMA {schema} AUTHORIZATION {migrator}"),
            format!("GRANT USAGE ON SCHEMA {schema} TO {runtime}"),
            format!("ALTER DEFAULT PRIVILEGES FOR ROLE {migrator} IN SCHEMA {schema} GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO {runtime}"),
            format!("ALTER DEFAULT PRIVILEGES FOR ROLE {migrator} IN SCHEMA {schema} GRANT USAGE,SELECT ON SEQUENCES TO {runtime}"),
        ] {
            sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&administrator).await.unwrap();
        }
        config.schema = schema.clone();
        config.database = config.database.clone().username(&migrator).password(&password);
        let migrated = media_server::connect(config.clone(), true).await.unwrap();
        let allowed: bool = sqlx::query_scalar("SELECT has_database_privilege(current_user,current_database(),'CREATE')").fetch_one(&migrated.db).await.unwrap();
        assert!(!allowed);
        let migrations: i64 = sqlx::query_scalar("SELECT count(*) FROM _sqlx_migrations WHERE success").fetch_one(&migrated.db).await.unwrap();
        let mut sources: Vec<_> = std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/migrations")).unwrap()
            .map(|entry| entry.unwrap().path()).filter(|path| path.extension().is_some_and(|extension| extension == "sql")).collect();
        sources.sort();
        assert_eq!(migrations, sources.len() as i64);
        let applied: Vec<(i64,Vec<u8>)> = sqlx::query_as("SELECT version,checksum FROM _sqlx_migrations WHERE success ORDER BY version").fetch_all(&migrated.db).await.unwrap();
        for (path,(version,checksum)) in sources.iter().zip(applied) {
            let name = path.file_name().unwrap().to_str().unwrap();
            assert_eq!(version,name.split('_').next().unwrap().parse::<i64>().unwrap());
            assert_eq!(checksum,Sha384::digest(std::fs::read(path).unwrap()).to_vec());
        }
        config.database = config.database.clone().username(&runtime);
        let app = media_server::connect(config, false).await.unwrap();
        assert_eq!(app.server_id, migrated.server_id);
        sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,'scan','{}','role-check')").bind(Uuid::new_v4()).execute(&app.db).await.unwrap();
        let error = sqlx::query("CREATE TABLE forbidden_schema_change (id integer)").execute(&app.db).await.unwrap_err();
        assert_eq!(error.as_database_error().unwrap().code().as_deref(), Some("42501"));
        for table in ["installation", "_sqlx_migrations"] {
            let error = sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table} WHERE false"))).execute(&app.db).await.unwrap_err();
            assert_eq!(error.as_database_error().unwrap().code().as_deref(), Some("42501"));
        }
        app.db.close().await;
        migrated.db.close().await;
    }).catch_unwind().await;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DROP SCHEMA IF EXISTS {schema} CASCADE"
    )))
    .execute(&administrator)
    .await
    .unwrap();
    for role in [&migrator, &runtime] {
        sqlx::query(sqlx::AssertSqlSafe(format!("DROP OWNED BY {role}")))
            .execute(&administrator)
            .await
            .unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("DROP ROLE {role}")))
            .execute(&administrator)
            .await
            .unwrap();
    }
    administrator.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
