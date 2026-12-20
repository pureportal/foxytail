use crate::{
    AppState,
    error::{ApiError, ApiResult},
    television::episode_metadata::PROJECTION,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineReference {
    pub id: Uuid,
    pub title: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineMetadata {
    pub kind: String,
    pub title: String,
    pub year: Option<i32>,
    pub overview: Option<String>,
    pub duration: f64,
    pub series: Option<OfflineReference>,
    pub season: Option<i32>,
    pub episode: Option<i32>,
    pub release: Option<OfflineReference>,
    pub disc: Option<i32>,
    pub track: Option<i32>,
    pub artist: Option<String>,
    pub movie_id: Option<Uuid>,
}

pub(super) async fn load(
    state: &AppState,
    item: Uuid,
    duration: f64,
) -> ApiResult<OfflineMetadata> {
    let sql = format!(
        "SELECT jsonb_build_object(
            'kind',i.kind,
            'title',COALESCE(x.title,mw.title,i.title),
            'year',COALESCE(mw.year,r.year,CASE WHEN i.metadata->>'year' ~ '^[0-9]{{1,4}}$' THEN (i.metadata->>'year')::integer END),
            'overview',NULLIF(i.metadata->>'overview',''),
            'duration',$2::double precision,
            'series',CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id',s.id,'title',s.title) END,
            'season',n.number,
            'episode',e.number,
            'release',CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('id',r.id,'title',r.title) END,
            'disc',d.number,
            'track',t.number,
            'artist',(SELECT string_agg(c.credited_name||c.joinphrase,'' ORDER BY c.position) FROM music_credits c WHERE c.item_id=i.id AND c.role='artist'),
            'movie_id',mi.movie_id)
        FROM items i JOIN libraries l ON l.id=i.library_id
        LEFT JOIN movie_items mi ON mi.item_id=i.id
        LEFT JOIN movie_works mw ON mw.id=mi.movie_id
        LEFT JOIN LATERAL (SELECT e.* FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=i.id ORDER BY e.season_id NULLS LAST,e.number,e.id LIMIT 1) e ON true
        LEFT JOIN tv_seasons n ON n.id=e.season_id
        LEFT JOIN tv_series s ON s.id=e.series_id
        LEFT JOIN LATERAL ({PROJECTION}) x ON true
        LEFT JOIN music_tracks t ON t.item_id=i.id
        LEFT JOIN music_releases r ON r.id=t.release_id
        LEFT JOIN music_discs d ON d.id=t.disc_id
        WHERE i.id=$1"
    );
    let value: Option<serde_json::Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(item)
        .bind(duration)
        .fetch_optional(&state.db)
        .await?;
    serde_json::from_value(value.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?).map_err(
        |_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "response_contract_failure",
            )
        },
    )
}
