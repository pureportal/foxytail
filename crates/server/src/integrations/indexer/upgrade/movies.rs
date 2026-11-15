use super::{Thresholds, open, pace, source};
use crate::{
    AppState,
    error::ApiResult,
    integrations::Integration,
    metadata::providers::Reference,
    requests::{creation, scope::RequestScope},
};
use uuid::Uuid;

pub(super) struct Candidate {
    pub item: Uuid,
    pub file: Uuid,
    tmdb: String,
    protected: bool,
    pub resolution: Option<u16>,
}

type DueVersion = (Uuid, Uuid, String, bool, i16, bool, i64);

pub(super) async fn candidates(
    state: &AppState,
    thresholds: &Thresholds,
    limit: i64,
) -> ApiResult<(Vec<Candidate>, i64)> {
    let rows: Vec<DueVersion> = sqlx::query_as(
        "WITH versions AS (
            SELECT DISTINCT ON (m.item_id) w.id movie,m.item_id item,f.id file,w.external_ids->'tmdb:movie'->>'id' tmdb,l.protected,
                video_resolution_class(f.video_resolution) resolution,
                CASE WHEN title_is_anime('movie',w.external_ids) THEN CASE WHEN l.protected THEN $4 ELSE $2 END WHEN l.protected THEN $3 ELSE $1 END wanted,
                f.size::float8/nullif(CASE WHEN f.probe->'format'->>'duration' ~ '^[0-9]+([.][0-9]+)?$' THEN (f.probe->'format'->>'duration')::float8 END,0) bitrate,
                max(video_resolution_class(f.video_resolution)) OVER (PARTITION BY w.id) top
            FROM movie_works w
            JOIN libraries l ON l.id=w.library_id AND l.available AND l.managed
            JOIN movie_items m ON m.movie_id=w.id AND m.extra_type IS NULL
            JOIN media_files f ON f.item_id=m.item_id AND f.available AND f.video_resolution IS NOT NULL
            WHERE w.external_ids->'tmdb:movie'->>'id' IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM requests r WHERE r.provider='tmdb:movie' AND r.external_id=w.external_ids->'tmdb:movie'->>'id' AND r.status NOT IN ('available','cancelled','rejected'))
            ORDER BY m.item_id,video_resolution_class(f.video_resolution) DESC,f.size DESC
        ), due AS (
            SELECT DISTINCT ON (v.movie) v.*,v.resolution=v.top AND v.resolution<v.wanted widening,c.next_check_at
            FROM versions v LEFT JOIN movie_upgrade_checks c ON c.item_id=v.item
            WHERE c.next_check_at IS NULL OR c.next_check_at<=now()
            ORDER BY v.movie,c.next_check_at NULLS FIRST,v.resolution-v.wanted,v.bitrate NULLS FIRST
        )
        SELECT item,file,tmdb,protected,resolution,widening,count(*) OVER () FROM due
        ORDER BY next_check_at NULLS FIRST,resolution-wanted,bitrate NULLS FIRST,movie LIMIT $5",
    )
    .bind(thresholds.movies)
    .bind(thresholds.anime)
    .bind(thresholds.adult)
    .bind(thresholds.hentai)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    let due = rows.first().map_or(0, |row| row.6);
    Ok((
        rows.into_iter()
            .map(
                |(item, file, tmdb, protected, resolution, widening, _)| Candidate {
                    item,
                    file,
                    tmdb,
                    protected,
                    resolution: (!widening).then_some(resolution as u16),
                },
            )
            .collect(),
        due,
    ))
}

pub(super) async fn remember(
    connection: &mut sqlx::PgConnection,
    candidate: &Candidate,
    started: Option<(Uuid, i32)>,
) -> ApiResult<()> {
    let previous: Option<(i32, i32)> =
        sqlx::query_as("SELECT misses,base_days FROM movie_upgrade_checks WHERE item_id=$1")
            .bind(candidate.item)
            .fetch_optional(&mut *connection)
            .await?;
    let schedule = pace::Schedule::after(previous, started.map(|(_, base)| base));
    sqlx::query("INSERT INTO movie_upgrade_checks(item_id,request_id,checked_at,next_check_at,misses,base_days) VALUES($1,$2,now(),now()+make_interval(days=>$3),$4,$5) ON CONFLICT(item_id) DO UPDATE SET request_id=excluded.request_id,checked_at=excluded.checked_at,next_check_at=excluded.next_check_at,misses=excluded.misses,base_days=excluded.base_days")
        .bind(candidate.item)
        .bind(started.map(|(request, _)| request))
        .bind(schedule.wait_days)
        .bind(schedule.misses)
        .bind(schedule.base_days)
        .execute(connection)
        .await?;
    Ok(())
}

async fn start(
    state: &AppState,
    profile: Uuid,
    integration: &Integration,
    candidate: &Candidate,
) -> ApiResult<()> {
    let reference = Reference {
        entity: "movie".into(),
        id: candidate.tmdb.clone(),
        locale: "en-US".into(),
    };
    let (source, title) = source(state, integration, &reference, candidate.protected).await?;
    let request = creation::ResolvedRequest {
        title,
        kind: "movie".into(),
        protected: candidate.protected,
        scope: RequestScope::Title,
        source: Some(source),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: candidate.resolution,
        upgrade_files: vec![candidate.file],
    };
    let mut tx = state.db.begin().await?;
    let started = open(&mut tx, profile, &request).await?;
    remember(&mut tx, candidate, Some(started)).await?;
    tx.commit().await?;
    Ok(())
}

pub(super) async fn check(
    state: &AppState,
    profile: Uuid,
    integration: &Integration,
    candidates: &[Candidate],
) -> ApiResult<()> {
    for candidate in candidates {
        if let Err(error) = start(state, profile, integration, candidate).await {
            tracing::warn!(error_code = error.1, "Movie upgrade check not started");
            remember(&mut *state.db.acquire().await?, candidate, None).await?;
        }
    }
    Ok(())
}
