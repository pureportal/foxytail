use super::{Source, Targets};
use crate::AppState;
use anyhow::Result;
use uuid::Uuid;

const PAIRS: &str = "SELECT DISTINCT ON (m.item_id) m.item_id AS old,f.item_id AS new FROM library_migration_files m JOIN media_files f ON f.path=m.destination AND f.available WHERE m.migration_id=$1 ORDER BY m.item_id,m.destination";

const SERIES: &str = "SELECT DISTINCT ON (oe.series_id) oe.series_id AS old,ne.series_id AS new FROM pairs JOIN tv_episode_items om ON om.item_id=pairs.old JOIN tv_episodes oe ON oe.id=om.episode_id JOIN tv_episode_items nm ON nm.item_id=pairs.new JOIN tv_episodes ne ON ne.id=nm.episode_id ORDER BY oe.series_id,ne.series_id";

const MOVIES: &str = "SELECT DISTINCT ON (om.movie_id) om.movie_id AS old,nm.movie_id AS new FROM pairs JOIN movie_items om ON om.item_id=pairs.old JOIN movie_items nm ON nm.item_id=pairs.new ORDER BY om.movie_id,nm.movie_id";

fn with_pairs(statement: &str) -> String {
    format!("WITH pairs AS ({PAIRS}),series AS ({SERIES}),movies AS ({MOVIES}) {statement}")
}

pub(super) async fn user_data(
    state: &AppState,
    migration: Uuid,
    sources: &[Source],
    targets: &Targets,
) -> Result<()> {
    let mut tx = state.db.begin().await?;
    for statement in [
        "INSERT INTO progress(profile_id,item_id,position,duration,watched,revision,updated_at) SELECT DISTINCT ON (p.profile_id,pairs.new) p.profile_id,pairs.new,p.position,p.duration,p.watched,p.revision,p.updated_at FROM progress p JOIN pairs ON pairs.old=p.item_id ORDER BY p.profile_id,pairs.new,p.updated_at DESC ON CONFLICT(profile_id,item_id) DO UPDATE SET position=EXCLUDED.position,duration=EXCLUDED.duration,watched=progress.watched OR EXCLUDED.watched,updated_at=EXCLUDED.updated_at WHERE EXCLUDED.updated_at>progress.updated_at",
        "INSERT INTO favorites(profile_id,item_id) SELECT DISTINCT f.profile_id,pairs.new FROM favorites f JOIN pairs ON pairs.old=f.item_id ON CONFLICT DO NOTHING",
        "UPDATE playlist_items entry SET item_id=pairs.new FROM pairs WHERE entry.item_id=pairs.old AND NOT EXISTS(SELECT 1 FROM playlist_items present WHERE present.playlist_id=entry.playlist_id AND present.item_id=pairs.new)",
        "INSERT INTO request_items(request_id,item_id) SELECT r.request_id,pairs.new FROM request_items r JOIN pairs ON pairs.old=r.item_id ON CONFLICT DO NOTHING",
        "INSERT INTO request_episode_items(request_id,season,episode,item_id) SELECT r.request_id,r.season,r.episode,pairs.new FROM request_episode_items r JOIN pairs ON pairs.old=r.item_id ON CONFLICT DO NOTHING",
        "UPDATE items fresh SET metadata=previous.metadata,locked_fields=previous.locked_fields FROM pairs JOIN items previous ON previous.id=pairs.old WHERE fresh.id=pairs.new AND cardinality(previous.locked_fields)>0",
        "INSERT INTO watchlist(id,profile_id,library_id,item_id,created_at) SELECT gen_random_uuid(),w.profile_id,fresh.library_id,pairs.new,w.created_at FROM watchlist w JOIN pairs ON pairs.old=w.item_id JOIN items fresh ON fresh.id=pairs.new WHERE NOT EXISTS(SELECT 1 FROM watchlist present WHERE present.profile_id=w.profile_id AND present.item_id=pairs.new)",
        "INSERT INTO watchlist(id,profile_id,library_id,series_id,created_at) SELECT gen_random_uuid(),w.profile_id,fresh.library_id,series.new,w.created_at FROM watchlist w JOIN series ON series.old=w.series_id JOIN tv_series fresh ON fresh.id=series.new WHERE NOT EXISTS(SELECT 1 FROM watchlist present WHERE present.profile_id=w.profile_id AND present.series_id=series.new)",
        "INSERT INTO watchlist(id,profile_id,library_id,movie_id,created_at) SELECT gen_random_uuid(),w.profile_id,fresh.library_id,movies.new,w.created_at FROM watchlist w JOIN movies ON movies.old=w.movie_id JOIN movie_works fresh ON fresh.id=movies.new WHERE NOT EXISTS(SELECT 1 FROM watchlist present WHERE present.profile_id=w.profile_id AND present.movie_id=movies.new)",
    ] {
        sqlx::query(sqlx::AssertSqlSafe(with_pairs(statement)))
            .bind(migration)
            .execute(&mut *tx)
            .await?;
    }
    for source in sources {
        let target = if source.protected {
            targets.private.unwrap_or(targets.public)
        } else {
            targets.public
        };
        let collections: Vec<(Uuid, Uuid, String)> =
            sqlx::query_as("SELECT id,profile_id,name FROM collections WHERE library_id=$1")
                .bind(source.id)
                .fetch_all(&mut *tx)
                .await?;
        for (collection, profile, name) in collections {
            let copy = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO collections(id,profile_id,library_id,name) VALUES($1,$2,$3,$4)",
            )
            .bind(copy)
            .bind(profile)
            .bind(target)
            .bind(&name)
            .execute(&mut *tx)
            .await?;
            sqlx::query(sqlx::AssertSqlSafe(with_pairs("INSERT INTO collection_entries(id,collection_id,library_id,position,item_id,series_id,movie_id) SELECT gen_random_uuid(),$2,$3,(row_number() OVER (ORDER BY e.position)-1)::integer,pairs.new,series.new,movies.new FROM collection_entries e LEFT JOIN pairs ON pairs.old=e.item_id LEFT JOIN series ON series.old=e.series_id LEFT JOIN movies ON movies.old=e.movie_id LEFT JOIN items fresh ON fresh.id=pairs.new LEFT JOIN tv_series show ON show.id=series.new LEFT JOIN movie_works film ON film.id=movies.new WHERE e.collection_id=$4 AND (fresh.library_id=$3 OR show.library_id=$3 OR film.library_id=$3)")))
                .bind(migration)
                .bind(copy)
                .bind(target)
                .bind(collection)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

pub(super) async fn retire_sources(
    state: &AppState,
    migration: Uuid,
    sources: &[Source],
    targets: &Targets,
) -> Result<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM items i WHERE i.id IN (SELECT item_id FROM library_migration_files WHERE migration_id=$1) AND EXISTS(SELECT 1 FROM library_migration_files m JOIN media_files f ON f.path=m.destination AND f.available WHERE m.migration_id=$1 AND m.item_id=i.id) AND NOT EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.id NOT IN (SELECT file_id FROM library_migration_files WHERE migration_id=$1))")
        .bind(migration)
        .execute(&mut *tx)
        .await?;
    let mut remaining = Vec::new();
    for source in sources {
        let target = if source.protected {
            targets.private.unwrap_or(targets.public)
        } else {
            targets.public
        };
        let occupied: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM items WHERE library_id=$1)")
                .bind(source.id)
                .fetch_one(&mut *tx)
                .await?;
        if occupied {
            remaining.push(source.id);
            continue;
        }
        for statement in [
            "UPDATE acquisitions SET library_id=$2,folder_id=NULL WHERE library_id=$1",
            "UPDATE import_journal SET library_id=$2 WHERE library_id=$1",
            "UPDATE automatic_acquisitions SET library_id=$2 WHERE library_id=$1",
            "UPDATE request_search_monitors SET automatic_library_id=$2,automatic_folder_id=NULL WHERE automatic_library_id=$1",
            "DELETE FROM libraries WHERE id=$1",
        ] {
            sqlx::query(statement)
                .bind(source.id)
                .bind(target)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    for library in remaining {
        crate::jobs::enqueue(
            state,
            "scan",
            serde_json::json!({"library_id":library}),
            format!("scan:{library}"),
        )
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    }
    Ok(())
}
