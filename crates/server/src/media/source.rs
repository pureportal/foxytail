use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) async fn invalidate_in(
    connection: &mut PgConnection,
    file: Uuid,
    revision: Option<&str>,
    probe: &Value,
) -> Result<bool, sqlx::Error> {
    let current: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM media_files WHERE id=$1 AND file_revision IS NOT DISTINCT FROM $2 AND probe=$3 FOR UPDATE",
    )
    .bind(file)
    .bind(revision)
    .bind(probe)
    .fetch_optional(&mut *connection)
    .await?;
    if current.is_none() {
        return Ok(false);
    }
    sqlx::query("UPDATE media_files SET available=false WHERE id=$1 AND available")
        .bind(file)
        .execute(&mut *connection)
        .await?;
    if !super::input::supported(probe) {
        sqlx::query(
            "UPDATE playback_sessions SET cancelled=true WHERE file_id=$1 AND NOT cancelled",
        )
        .bind(file)
        .execute(connection)
        .await?;
    }
    Ok(true)
}
