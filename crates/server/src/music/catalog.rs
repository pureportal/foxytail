use super::models::*;
use crate::catalog::ITEM_VALUE;
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct ArtistQuery {
    #[serde(default)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct ReleaseQuery {
    #[serde(default)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub artist_id: Option<Uuid>,
    pub group_id: Option<Uuid>,
    pub genre: Option<String>,
    pub label: Option<String>,
    pub year: Option<i32>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct FacetQuery {
    pub library_id: Option<Uuid>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct TrackQuery {
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}

fn page_limit(query: &str, limit: Option<u32>) -> ApiResult<i64> {
    let limit = limit.unwrap_or(50);
    if query.len() > 200 || query.chars().any(char::is_control) || !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_music_query"));
    }
    Ok(limit.into())
}

pub(crate) const TRACK_VISIBLE: &str = "l.available AND NOT l.protected AND i.kind='music' AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)";
fn artist_value() -> String {
    format!(
        "{} || jsonb_build_object('artwork',{})",
        "jsonb_build_object('id',a.id,'library_id',a.library_id,'name',a.name,'external_id',a.external_id,'identity_review',a.identity_review,'track_count',(SELECT count(DISTINCT c.item_id) FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id JOIN items i ON i.id=t.item_id WHERE c.artist_id=a.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)),'recording_count',(SELECT count(DISTINCT t.recording_id) FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id WHERE c.artist_id=a.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available)),'release_count',(SELECT count(DISTINCT t.release_id) FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id WHERE c.artist_id=a.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available)))",
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Artist)
    )
}
fn release_value() -> String {
    format!(
        "{} || jsonb_build_object('artwork',{})",
        "jsonb_build_object('id',r.id,'library_id',r.library_id,'group_id',r.group_id,'title',r.title,'edition',r.edition,'catalog_number',r.catalog_number,'label',r.label,'year',r.year,'genres',to_jsonb(r.genres),'external_id',r.external_id,'track_count',(SELECT count(*) FROM music_tracks t WHERE t.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available)),'disc_count',(SELECT count(DISTINCT t.disc_id) FROM music_tracks t WHERE t.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available)),'artists',COALESCE((SELECT jsonb_agg(jsonb_build_object('artist_id',c.artist_id,'name',c.credited_name,'role',c.role,'position',c.position,'joinphrase',c.joinphrase) ORDER BY c.role,c.position,c.credited_name) FROM(SELECT DISTINCT c.artist_id,c.credited_name,c.role,c.position,c.joinphrase FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id WHERE t.release_id=r.id AND c.role IN ('album_artist','artist') AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available) ORDER BY c.role,c.position,c.credited_name LIMIT 100) c),'[]'::jsonb))",
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Release)
    )
}

pub(crate) fn artist_filter() -> String {
    format!(
        "l.available AND NOT l.protected AND EXISTS(SELECT 1 FROM library_folders lf WHERE lf.library_id=l.id AND lf.kind='music') AND {} AND EXISTS(SELECT 1 FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id WHERE c.artist_id=a.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available))",
        catalog::ACCESS
    )
}
pub(crate) fn release_filter() -> String {
    format!(
        "l.available AND NOT l.protected AND EXISTS(SELECT 1 FROM library_folders lf WHERE lf.library_id=l.id AND lf.kind='music') AND {} AND EXISTS(SELECT 1 FROM music_tracks t WHERE t.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available))",
        catalog::ACCESS
    )
}

#[utoipa::path(get,path="/api/v1/music/artists",operation_id="music_artists",tag="music",params(ArtistQuery),responses((status=200,body=MusicArtistPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn artists(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ArtistQuery>,
) -> ApiResult<Json<MusicArtistPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = page_limit(&input.query, input.limit)?;
    let filter = format!(
        "{} AND ($4='' OR a.name ILIKE '%' || $4 || '%') AND ($5::uuid IS NULL OR a.library_id=$5)",
        artist_filter()
    );
    let anchor = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT a.sort_name,a.id FROM music_artists a JOIN libraries l ON l.id=a.library_id WHERE {filter} AND a.id=$6"
        );
        Some(
            sqlx::query_as::<_, (String, Uuid)>(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(&input.query)
                .bind(input.library_id)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT {} FROM music_artists a JOIN libraries l ON l.id=a.library_id WHERE {filter} AND ($7::uuid IS NULL OR (a.sort_name,a.id)>($6::text,$7::uuid)) ORDER BY a.sort_name,a.id LIMIT $8",
        artist_value()
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(&input.query)
        .bind(input.library_id)
        .bind(anchor.as_ref().map(|(name, _)| name))
        .bind(anchor.as_ref().map(|(_, id)| id))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let cursor = more.then(|| rows.last().unwrap()["id"].clone());
    crate::api::response(json!({"items":rows,"next_cursor":cursor}))
}

#[utoipa::path(get,path="/api/v1/music/artists/{id}",operation_id="music_artist",tag="music",params(("id"=Uuid,Path)),responses((status=200,body=MusicArtist),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn artist(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<MusicArtist>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "SELECT {} FROM music_artists a JOIN libraries l ON l.id=a.library_id WHERE {} AND a.id=$4",
        artist_value(),
        artist_filter()
    );
    crate::api::response(
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(id)
            .fetch_one(&state.db)
            .await?,
    )
}

#[utoipa::path(get,path="/api/v1/music/releases",operation_id="music_releases",tag="music",params(ReleaseQuery),responses((status=200,body=MusicReleasePage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn releases(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ReleaseQuery>,
) -> ApiResult<Json<MusicReleasePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = page_limit(&input.query, input.limit)?;
    for value in [&input.genre, &input.label].into_iter().flatten() {
        page_limit(value, None)?;
    }
    if input.year.is_some_and(|year| !(1..=9999).contains(&year)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_music_query"));
    }
    let filter = format!(
        "{} AND ($4='' OR r.title ILIKE '%' || $4 || '%') AND ($5::uuid IS NULL OR r.library_id=$5) AND ($6::uuid IS NULL OR EXISTS(SELECT 1 FROM music_credits c JOIN music_tracks t ON t.item_id=c.item_id WHERE c.artist_id=$6 AND t.release_id=r.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available))) AND ($7::uuid IS NULL OR r.group_id=$7) AND ($8::text IS NULL OR EXISTS(SELECT 1 FROM unnest(r.genres) AS genre(name) WHERE lower(genre.name)=lower($8))) AND ($9::text IS NULL OR lower(r.label)=lower($9)) AND ($10::integer IS NULL OR r.year=$10)",
        release_filter()
    );
    let anchor = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT r.sort_title,r.id FROM music_releases r JOIN libraries l ON l.id=r.library_id WHERE {filter} AND r.id=$11"
        );
        Some(
            sqlx::query_as::<_, (String, Uuid)>(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(&input.query)
                .bind(input.library_id)
                .bind(input.artist_id)
                .bind(input.group_id)
                .bind(&input.genre)
                .bind(&input.label)
                .bind(input.year)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT {} FROM music_releases r JOIN libraries l ON l.id=r.library_id WHERE {filter} AND ($12::uuid IS NULL OR (r.sort_title,r.id)>($11::text,$12::uuid)) ORDER BY r.sort_title,r.id LIMIT $13",
        release_value()
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(&input.query)
        .bind(input.library_id)
        .bind(input.artist_id)
        .bind(input.group_id)
        .bind(&input.genre)
        .bind(&input.label)
        .bind(input.year)
        .bind(anchor.as_ref().map(|(name, _)| name))
        .bind(anchor.as_ref().map(|(_, id)| id))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let cursor = more.then(|| rows.last().unwrap()["id"].clone());
    crate::api::response(json!({"items":rows,"next_cursor":cursor}))
}

#[utoipa::path(get,path="/api/v1/music/facets",operation_id="music_facets",tag="music",params(FacetQuery),responses((status=200,body=MusicFacets),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn facets(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<FacetQuery>,
) -> ApiResult<Json<MusicFacets>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "SELECT jsonb_build_object('name',min(genre.name),'count',count(DISTINCT r.id)) FROM music_releases r JOIN libraries l ON l.id=r.library_id CROSS JOIN unnest(r.genres) AS genre(name) WHERE {} AND ($4::uuid IS NULL OR r.library_id=$4) GROUP BY lower(genre.name) ORDER BY count(DISTINCT r.id) DESC,lower(genre.name) LIMIT 40",
        release_filter()
    );
    let genres: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .fetch_all(&state.db)
        .await?;
    crate::api::response(json!({ "genres": genres }))
}

async fn release_record(state: &AppState, identity: &auth::Identity, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {} FROM music_releases r JOIN libraries l ON l.id=r.library_id WHERE {} AND r.id=$4",
        release_value(),
        release_filter()
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_one(&state.db)
        .await?)
}

#[utoipa::path(get,path="/api/v1/music/releases/{id}",operation_id="music_release",tag="music",params(("id"=Uuid,Path)),responses((status=200,body=MusicReleaseDetail),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn release(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<MusicReleaseDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let release = release_record(&state, &identity, id).await?;
    let discs:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',d.id,'number',d.number,'track_count',count(*)) FROM music_discs d JOIN music_tracks t ON t.disc_id=d.id WHERE d.release_id=$1 AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=t.item_id AND f.available) GROUP BY d.id ORDER BY d.number NULLS LAST,d.id").bind(id).fetch_all(&state.db).await?;
    crate::api::response(json!({"release":release,"discs":discs}))
}

#[utoipa::path(get,path="/api/v1/music/releases/{id}/tracks",operation_id="music_release_tracks",tag="music",params(("id"=Uuid,Path),TrackQuery),responses((status=200,body=MusicTrackPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn tracks(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<TrackQuery>,
) -> ApiResult<Json<MusicTrackPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = page_limit("", input.limit)?;
    release_record(&state, &identity, id).await?;
    let filter = format!(
        "{} AND {TRACK_VISIBLE} AND t.release_id=$4",
        catalog::ACCESS
    );
    let anchor = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT COALESCE(d.number,2147483647),COALESCE(t.number,2147483647),t.sort_position,i.sort_title,i.id FROM music_tracks t JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=t.library_id JOIN music_discs d ON d.id=t.disc_id WHERE {filter} AND i.id=$5"
        );
        Some(
            sqlx::query_as::<_, (i32, i32, String, String, Uuid)>(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(id)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT jsonb_build_object('item',{ITEM_VALUE},'recording_id',rr.id,'recording_title',rr.title,'recording_external_id',rr.external_id,'identity_review',rr.identity_review,'release_id',t.release_id,'disc_id',t.disc_id,'disc_number',d.number,'number',t.number,'position_label',t.position_label,'credits',COALESCE((SELECT jsonb_agg(jsonb_build_object('artist_id',c.artist_id,'name',c.credited_name,'role',c.role,'position',c.position,'joinphrase',c.joinphrase) ORDER BY c.role,c.position) FROM music_credits c WHERE c.item_id=i.id),'[]'::jsonb)) FROM music_tracks t JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=t.library_id JOIN music_discs d ON d.id=t.disc_id JOIN music_recordings rr ON rr.id=t.recording_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {filter} AND ($9::uuid IS NULL OR (COALESCE(d.number,2147483647),COALESCE(t.number,2147483647),t.sort_position,i.sort_title,i.id)>($5::integer,$6::integer,$7::text,$8::text,$9::uuid)) ORDER BY COALESCE(d.number,2147483647),COALESCE(t.number,2147483647),t.sort_position,i.sort_title,i.id LIMIT $10"
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(anchor.as_ref().map(|a| a.0))
        .bind(anchor.as_ref().map(|a| a.1))
        .bind(anchor.as_ref().map(|a| &a.2))
        .bind(anchor.as_ref().map(|a| &a.3))
        .bind(anchor.as_ref().map(|a| a.4))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let cursor = more.then(|| rows.last().unwrap()["item"]["id"].clone());
    crate::api::response(json!({"items":rows,"next_cursor":cursor}))
}
