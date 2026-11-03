use crate::AppState;
use anyhow::{Result, ensure};

pub(super) struct Writer {
    connection: sqlx::PgConnection,
    key: String,
}

impl Writer {
    pub(super) async fn acquire(state: &AppState) -> Result<Self> {
        let mut connection = state.db.acquire().await?.detach();
        let key = format!("foxytail:{}:artwork_writer", state.config.schema);
        sqlx::query("SELECT pg_advisory_lock(hashtextextended($1,0))")
            .bind(&key)
            .execute(&mut connection)
            .await?;
        Ok(Self { connection, key })
    }

    pub(super) async fn release(mut self) -> Result<()> {
        let released: bool =
            sqlx::query_scalar("SELECT pg_advisory_unlock(hashtextextended($1,0))")
                .bind(&self.key)
                .fetch_one(&mut self.connection)
                .await?;
        ensure!(released, "Artwork writer lease unavailable");
        Ok(())
    }
}
