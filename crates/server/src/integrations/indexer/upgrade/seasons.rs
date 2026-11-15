use super::{Thresholds, open, pace, source};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::{
        providers::Reference,
        search::{models::ProviderRequestInput, scopes},
    },
    requests::{creation, scope::RequestScope},
};
use axum::http::StatusCode;
use uuid::Uuid;

pub(super) struct Candidate {
    pub series: Uuid,
    pub season: i32,
    kind: String,
    protected: bool,
    tmdb: String,
    pub class: i16,
    pub strict: bool,
    pub episodes: Vec<(i32, Uuid)>,
}

type OwnedEpisode = (Uuid, String, bool, String, i32, i16, bool, i32, Uuid, i64);

pub(super) async fn candidates(
    state: &AppState,
    thresholds: &Thresholds,
    limit: i64,
) -> ApiResult<(Vec<Candidate>, i64)> {
    let rows: Vec<OwnedEpisode> = sqlx::query_as(
        "WITH files AS (
            SELECT DISTINCT ON (e.id,m.item_id) s.id series,s.kind,l.protected,s.external_ids->'tmdb:tv'->>'id' tmdb,n.number season,e.id episode_id,e.number episode,f.id file,
                video_resolution_class(f.video_resolution) resolution,
                CASE WHEN s.kind='anime' THEN CASE WHEN l.protected THEN $4 ELSE $2 END WHEN l.protected THEN $3 ELSE $1 END wanted,
                f.size::float8/nullif(CASE WHEN f.probe->'format'->>'duration' ~ '^[0-9]+([.][0-9]+)?$' THEN (f.probe->'format'->>'duration')::float8 END,0) bitrate
            FROM tv_series s
            JOIN libraries l ON l.id=s.library_id AND l.available AND l.managed
            JOIN tv_episodes e ON e.series_id=s.id
            JOIN tv_seasons n ON n.id=e.season_id AND n.number>0
            JOIN tv_episode_items m ON m.episode_id=e.id
            JOIN media_files f ON f.item_id=m.item_id AND f.available AND f.video_resolution IS NOT NULL
            WHERE s.external_ids->'tmdb:tv'->>'id' IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM requests r WHERE r.provider='tmdb:tv' AND r.external_id=s.external_ids->'tmdb:tv'->>'id' AND r.status NOT IN ('available','cancelled','rejected'))
            ORDER BY e.id,m.item_id,video_resolution_class(f.video_resolution) DESC,f.size DESC
        ), ranked AS (
            SELECT f.*,NOT (f.resolution=max(f.resolution) OVER (PARTITION BY f.episode_id) AND f.resolution<f.wanted) strict FROM files f
        ), groups AS (
            SELECT r.series,r.season,r.resolution,r.strict,min(r.wanted) wanted,min(r.bitrate) bitrate,c.next_check_at
            FROM ranked r
            LEFT JOIN season_upgrade_checks c ON c.series_id=r.series AND c.season=r.season AND c.resolution=r.resolution AND c.strict=r.strict
            WHERE c.next_check_at IS NULL OR c.next_check_at<=now()
            GROUP BY r.series,r.season,r.resolution,r.strict,c.next_check_at
        ), due AS (
            SELECT DISTINCT ON (g.series) g.* FROM groups g
            ORDER BY g.series,g.next_check_at NULLS FIRST,g.resolution-g.wanted,g.bitrate NULLS FIRST,g.season
        ), picked AS (
            SELECT d.*,count(*) OVER () total FROM due d
            ORDER BY d.next_check_at NULLS FIRST,d.resolution-d.wanted,d.bitrate NULLS FIRST,d.series,d.season
            LIMIT $5
        )
        SELECT p.series,r.kind,r.protected,r.tmdb,p.season,p.resolution,p.strict,r.episode,r.file,p.total
        FROM picked p
        JOIN ranked r ON r.series=p.series AND r.season=p.season AND r.resolution=p.resolution AND r.strict=p.strict
        ORDER BY p.series,r.episode,r.file",
    )
    .bind(thresholds.series)
    .bind(thresholds.anime)
    .bind(thresholds.adult)
    .bind(thresholds.hentai)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    let due = rows.first().map_or(0, |row| row.9);
    let mut candidates: Vec<Candidate> = Vec::new();
    for (series, kind, protected, tmdb, season, class, strict, episode, file, _) in rows {
        match candidates.last_mut() {
            Some(last) if last.series == series => last.episodes.push((episode, file)),
            _ => candidates.push(Candidate {
                series,
                season,
                kind,
                protected,
                tmdb,
                class,
                strict,
                episodes: vec![(episode, file)],
            }),
        }
    }
    Ok((candidates, due))
}

async fn remember(
    connection: &mut sqlx::PgConnection,
    candidate: &Candidate,
    started: Option<(Uuid, i32)>,
) -> ApiResult<()> {
    let previous: Option<(i32, i32)> = sqlx::query_as("SELECT misses,base_days FROM season_upgrade_checks WHERE series_id=$1 AND season=$2 AND resolution=$3 AND strict=$4")
        .bind(candidate.series)
        .bind(candidate.season)
        .bind(candidate.class)
        .bind(candidate.strict)
        .fetch_optional(&mut *connection)
        .await?;
    let schedule = pace::Schedule::after(previous, started.map(|(_, base)| base));
    sqlx::query("INSERT INTO season_upgrade_checks(series_id,season,resolution,strict,request_id,checked_at,next_check_at,misses,base_days) VALUES($1,$2,$3,$4,$5,now(),now()+make_interval(days=>$6),$7,$8) ON CONFLICT(series_id,season,resolution,strict) DO UPDATE SET request_id=excluded.request_id,checked_at=excluded.checked_at,next_check_at=excluded.next_check_at,misses=excluded.misses,base_days=excluded.base_days")
        .bind(candidate.series)
        .bind(candidate.season)
        .bind(candidate.class)
        .bind(candidate.strict)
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
        entity: "tv".into(),
        id: candidate.tmdb.clone(),
        locale: "en-US".into(),
    };
    let (source, title) = source(state, integration, &reference, candidate.protected).await?;
    let scope = RequestScope::Season {
        season: candidate.season as u32,
    };
    let listed = scopes::resolve(
        state,
        integration,
        &ProviderRequestInput {
            integration_id: integration.id,
            reference,
            kind: candidate.kind.clone(),
            scope: scope.clone(),
            protected: candidate.protected,
            languages: Vec::new(),
            resolution: None,
        },
        &source,
    )
    .await?;
    let owned = |number: u32| {
        candidate
            .episodes
            .iter()
            .filter(move |(episode, _)| *episode as u32 == number)
            .map(|(_, file)| *file)
    };
    let episodes: Vec<_> = listed
        .into_iter()
        .filter(|episode| owned(episode.episode).next().is_some())
        .collect();
    if episodes.is_empty() {
        return Err(ApiError(StatusCode::CONFLICT, "upgrade_episodes_unknown"));
    }
    let mut upgrade_files: Vec<Uuid> = episodes
        .iter()
        .flat_map(|episode| owned(episode.episode))
        .collect();
    upgrade_files.sort_unstable();
    upgrade_files.dedup();
    let request = creation::ResolvedRequest {
        title,
        kind: candidate.kind.clone(),
        protected: candidate.protected,
        scope,
        source: Some(source),
        episodes,
        languages: Vec::new(),
        resolution: candidate.strict.then_some(candidate.class as u16),
        upgrade_files,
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
            tracing::warn!(error_code = error.1, "Season upgrade check not started");
            remember(&mut *state.db.acquire().await?, candidate, None).await?;
        }
    }
    Ok(())
}
