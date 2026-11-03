use media_server::config::Config;
use sqlx::{Connection, PgConnection};
use std::time::Duration;
use uuid::Uuid;

async fn wait_for_transaction_command(observer: &mut PgConnection, pid: i32, command: &str) {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let received: bool = sqlx::query_scalar(
                "SELECT state='idle in transaction' AND query=$2 FROM pg_stat_activity WHERE pid=$1",
            )
            .bind(pid)
            .bind(command)
            .fetch_one(&mut *observer)
            .await
            .unwrap();
            if received {
                break;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn cancelled_transaction_starts_preserve_autocommit_and_outer_transactions() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let mut observer = PgConnection::connect_with(&config.database).await.unwrap();
    let state = media_server::connect(config, true).await.unwrap();
    sqlx::query("CREATE TABLE cancellation_commits(value integer PRIMARY KEY)")
        .execute(&state.db)
        .await
        .unwrap();
    let mut held = Vec::new();
    for _ in 0..15 {
        held.push(state.db.acquire().await.unwrap());
    }
    let mut connection = state.db.acquire().await.unwrap();
    let pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
        .fetch_one(&mut *connection)
        .await
        .unwrap();
    let mut begin = Box::pin(connection.begin());
    assert!(futures_util::poll!(&mut begin).is_pending());
    wait_for_transaction_command(&mut observer, pid, "BEGIN").await;
    drop(begin);
    drop(connection);
    let mut returned = state.db.acquire().await.unwrap();
    sqlx::query("INSERT INTO cancellation_commits VALUES(1)")
        .execute(&mut *returned)
        .await
        .unwrap();
    let committed: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM {schema}.cancellation_commits"
    )))
    .fetch_one(&mut observer)
    .await
    .unwrap();
    let returned_pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
        .fetch_one(&mut *returned)
        .await
        .unwrap();
    let open: bool =
        sqlx::query_scalar("SELECT xact_start IS NOT NULL FROM pg_stat_activity WHERE pid=$1")
            .bind(returned_pid)
            .fetch_one(&mut observer)
            .await
            .unwrap();
    sqlx::query("ROLLBACK")
        .execute(&mut *returned)
        .await
        .unwrap();
    drop(returned);
    drop(held);
    let mut outer = state.db.begin().await.unwrap();
    sqlx::query("INSERT INTO cancellation_commits VALUES(2)")
        .execute(&mut *outer)
        .await
        .unwrap();
    let pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
        .fetch_one(&mut *outer)
        .await
        .unwrap();
    let mut nested = Box::pin(outer.begin());
    assert!(futures_util::poll!(&mut nested).is_pending());
    wait_for_transaction_command(&mut observer, pid, "SAVEPOINT _sqlx_savepoint_1").await;
    drop(nested);
    sqlx::query("INSERT INTO cancellation_commits VALUES(3)")
        .execute(&mut *outer)
        .await
        .unwrap();
    outer.commit().await.unwrap();
    let values: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT value FROM {schema}.cancellation_commits ORDER BY value"
    )))
    .fetch_all(&mut observer)
    .await
    .unwrap();
    state.db.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&mut observer)
        .await
        .unwrap();
    assert!(
        !open,
        "Cancelled BEGIN leaked an open transaction into the pool"
    );
    assert_eq!(
        committed, 1,
        "Autocommit write was hidden in a leaked transaction"
    );
    assert_eq!(
        values,
        [1, 2, 3],
        "Cancelled savepoint discarded outer work"
    );
}
