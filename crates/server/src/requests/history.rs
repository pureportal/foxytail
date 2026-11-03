use serde_json::json;
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) async fn record_change(
    connection: &mut PgConnection,
    id: Uuid,
    status: &str,
    reason: Option<&str>,
) -> Result<(), sqlx::Error> {
    let protected: Option<bool> = sqlx::query_scalar("UPDATE requests SET status=$2,reason=$3,updated_at=now() WHERE id=$1 AND (status IS DISTINCT FROM $2 OR reason IS DISTINCT FROM $3) RETURNING protected")
        .bind(id).bind(status).bind(reason).fetch_optional(&mut *connection).await?;
    if let Some(protected) = protected {
        sqlx::query("INSERT INTO request_history(request_id,status,reason) VALUES($1,$2,$3)")
            .bind(id)
            .bind(status)
            .bind(reason)
            .execute(&mut *connection)
            .await?;
        sqlx::query("INSERT INTO events(profile_id,protected,kind,payload) SELECT profile_id,$2,'request_changed',$3 FROM request_interests WHERE request_id=$1")
            .bind(id).bind(protected).bind(json!({"request_id":id,"status":status,"reason":reason}))
            .execute(&mut *connection).await?;
        if status == "monitoring" && !protected {
            let next: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
                "SELECT next_search_at FROM request_search_monitors WHERE request_id=$1 AND enabled FOR SHARE",
            )
            .bind(id)
            .fetch_optional(&mut *connection)
            .await?;
            if let Some(next) = next {
                let job = crate::jobs::enqueue_in(
                    connection,
                    "release_search",
                    json!({"request_id":id}),
                    format!("release_search:{id}"),
                )
                .await?;
                sqlx::query("UPDATE jobs SET available_at=GREATEST($2,now()) WHERE id=$1 AND state='queued'")
                    .bind(job).bind(next).execute(&mut *connection).await?;
            }
        }
    }
    Ok(())
}
