use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

#[derive(Serialize)]
pub(super) struct ArtistSource {
    pub(super) artist_id: Uuid,
    pub(super) fields: Value,
    pub(super) explicit_name: bool,
}

pub(super) async fn sync(
    tx: &mut Transaction<'_, Postgres>,
    library: Uuid,
    item: Uuid,
    release: Option<(Uuid, Value)>,
    artists: Vec<ArtistSource>,
) -> Result<()> {
    let mut artist_ids: Vec<Uuid> =
        sqlx::query_scalar("SELECT artist_id FROM music_artist_sources WHERE item_id=$1")
            .bind(item)
            .fetch_all(&mut **tx)
            .await?;
    let old_release: Option<Uuid> =
        sqlx::query_scalar("SELECT release_id FROM music_release_sources WHERE item_id=$1")
            .bind(item)
            .fetch_optional(&mut **tx)
            .await?;
    let current_artists: Vec<Uuid> = artists.iter().map(|source| source.artist_id).collect();
    artist_ids.extend(&current_artists);
    sqlx::query("DELETE FROM music_artist_sources WHERE item_id=$1 AND NOT(artist_id=ANY($2))")
        .bind(item)
        .bind(&current_artists)
        .execute(&mut **tx)
        .await?;
    sqlx::query("INSERT INTO music_artist_sources(artist_id,item_id,fields,explicit_name) SELECT artist_id,$1,fields,explicit_name FROM jsonb_to_recordset($2) AS source(artist_id uuid,fields jsonb,explicit_name boolean) ON CONFLICT(artist_id,item_id) DO UPDATE SET fields=EXCLUDED.fields,explicit_name=EXCLUDED.explicit_name WHERE music_artist_sources.fields IS DISTINCT FROM EXCLUDED.fields OR music_artist_sources.explicit_name IS DISTINCT FROM EXCLUDED.explicit_name")
        .bind(item).bind(serde_json::to_value(artists)?).execute(&mut **tx).await?;
    let mut release_ids: Vec<Uuid> = old_release.into_iter().collect();
    if let Some((id, fields)) = release {
        release_ids.push(id);
        sqlx::query("INSERT INTO music_release_sources(item_id,release_id,fields) VALUES($1,$2,$3) ON CONFLICT(item_id) DO UPDATE SET release_id=EXCLUDED.release_id,fields=EXCLUDED.fields WHERE music_release_sources.release_id IS DISTINCT FROM EXCLUDED.release_id OR music_release_sources.fields IS DISTINCT FROM EXCLUDED.fields")
            .bind(item).bind(id).bind(fields).execute(&mut **tx).await?;
    } else {
        sqlx::query("DELETE FROM music_release_sources WHERE item_id=$1")
            .bind(item)
            .execute(&mut **tx)
            .await?;
    }
    refresh(tx, library, Some(&artist_ids), Some(&release_ids)).await
}

pub(super) async fn refresh(
    tx: &mut Transaction<'_, Postgres>,
    library: Uuid,
    artists: Option<&[Uuid]>,
    releases: Option<&[Uuid]>,
) -> Result<()> {
    sqlx::query("WITH picked AS MATERIALIZED(SELECT a.id,(SELECT s.fields FROM music_artist_sources s WHERE s.artist_id=a.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=s.item_id AND f.available) ORDER BY s.explicit_name DESC,s.item_id LIMIT 1) fields FROM music_artists a WHERE a.library_id=$1 AND ($2::uuid[] IS NULL OR a.id=ANY($2))) UPDATE music_artists a SET source_fields=p.fields FROM picked p WHERE a.id=p.id AND p.fields IS NOT NULL AND a.source_fields IS DISTINCT FROM p.fields")
        .bind(library).bind(artists).execute(&mut **tx).await?;
    let fields = ["title", "edition", "catalog_number", "label", "year"].map(|field| format!(
        "'{field}',coalesce((SELECT s.fields->'{field}' FROM music_release_sources s WHERE s.release_id=r.id AND s.fields->'{field}'<>'null'::jsonb AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=s.item_id AND f.available) ORDER BY s.item_id LIMIT 1),'null'::jsonb)"
    )).join(",");
    let genres = "'genres',coalesce((SELECT jsonb_agg(top.genre ORDER BY top.uses DESC,top.genre) FROM (SELECT g.genre,count(*) uses FROM music_release_sources s CROSS JOIN jsonb_array_elements_text(CASE WHEN jsonb_typeof(s.fields->'genres')='array' THEN s.fields->'genres' ELSE '[]'::jsonb END) g(genre) WHERE s.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=s.item_id AND f.available) GROUP BY g.genre ORDER BY uses DESC,g.genre LIMIT 10) top),'[]'::jsonb)";
    sqlx::query(sqlx::AssertSqlSafe(format!("WITH picked AS MATERIALIZED(SELECT r.id,jsonb_build_object({fields},{genres}) fields FROM music_releases r WHERE r.library_id=$1 AND ($2::uuid[] IS NULL OR r.id=ANY($2)) AND EXISTS(SELECT 1 FROM music_release_sources s WHERE s.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=s.item_id AND f.available))) UPDATE music_releases r SET source_fields=p.fields FROM picked p WHERE r.id=p.id AND r.source_fields IS DISTINCT FROM p.fields")))
        .bind(library).bind(releases).execute(&mut **tx).await?;
    Ok(())
}

pub(crate) async fn refresh_library(state: &crate::AppState, library: Uuid) -> Result<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':music:' || $1,0))",
    )
    .bind(library.to_string())
    .execute(&mut *tx)
    .await?;
    refresh(&mut tx, library, None, None).await?;
    tx.commit().await?;
    Ok(())
}
