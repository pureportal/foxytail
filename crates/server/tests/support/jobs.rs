use crate::job_dispatch;

use media_server::AppState;
use uuid::Uuid;

pub(crate) async fn run(state: &AppState, key: &str) {
    let (id, attempts): (Uuid, i32) =
        sqlx::query_as("SELECT id,attempts FROM jobs WHERE idempotency_key=$1 AND state='queued'")
            .bind(key)
            .fetch_one(&state.db)
            .await
            .unwrap();
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN id=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
        .bind(id).execute(&state.db).await.unwrap();
    assert!(
        job_dispatch::run_next(state).await.unwrap(),
        "No job ran for {key}"
    );
    let (status, actual): (String, i32) =
        sqlx::query_as("SELECT state,attempts FROM jobs WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert!(
        status == "done" || actual == attempts + 1,
        "Expected worker job {key}: {status}, attempt {actual}"
    );
}
