use sqlx::PgConnection;
use uuid::Uuid;

const WATCHED_SHARE: f64 = 0.92;

pub(super) fn finished(position: f64, duration: f64) -> bool {
    duration > 0. && position >= duration * WATCHED_SHARE
}

pub(super) async fn movie_completed(
    connection: &mut PgConnection,
    item_id: Uuid,
    position: f64,
    duration: f64,
) -> sqlx::Result<bool> {
    if !finished(position, duration) {
        return Ok(false);
    }
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM movie_items WHERE item_id=$1)")
        .bind(item_id)
        .fetch_one(connection)
        .await
}

pub(super) async fn mark_party_watched(
    connection: &mut PgConnection,
    session_id: Uuid,
    item_id: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO progress(profile_id,item_id,watched) SELECT p.id,$2,true FROM session_party sp JOIN profiles p ON p.account_id=sp.account_id WHERE sp.session_id=$1 ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=true,position=0,revision=progress.revision+1,updated_at=now() WHERE NOT progress.watched")
        .bind(session_id)
        .bind(item_id)
        .execute(connection)
        .await?;
    Ok(())
}
