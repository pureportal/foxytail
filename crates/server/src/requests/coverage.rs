mod books;
pub(crate) mod identities;
mod manual;
mod movies;
mod music;
mod television;
#[cfg(test)]
mod tests;

use crate::{AppState, error::ApiResult, metadata::providers::Patch};
use serde_json::Value;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct EpisodeLink {
    season: i32,
    episode: i32,
    item_id: Uuid,
}

type RequestCoverageRow = (String, Value, Option<Value>, bool, Option<i16>, bool);

struct Coverage {
    items: Vec<Uuid>,
    episodes: Vec<EpisodeLink>,
    complete: bool,
}

async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<Option<Coverage>> {
    let row: Option<RequestCoverageRow> = sqlx::query_as(
        "SELECT kind,scope,source_metadata,protected,resolution,upgrade FROM requests WHERE id=$1",
    )
    .bind(request)
    .fetch_optional(&mut *connection)
    .await?;
    let Some((kind, scope, source, protected, resolution, upgrade)) = row else {
        return Ok(None);
    };
    if upgrade {
        return upgraded(connection, request).await;
    }
    let scope = serde_json::from_value(scope).map_err(|_| {
        crate::error::ApiError(
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_request_scope",
        )
    })?;
    let Some(source) = source else {
        return manual::discover(connection, request, &kind, &scope, protected).await;
    };
    let source: Patch = serde_json::from_value(source).map_err(|_| {
        crate::error::ApiError(
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_request_source",
        )
    })?;
    match kind.as_str() {
        "movie" => movies::discover(connection, &source, protected, resolution).await,
        "series" | "anime" => {
            television::discover(
                connection,
                request,
                &television::Wanted {
                    kind: &kind,
                    scope: &scope,
                    source: &source,
                    protected,
                    resolution,
                },
            )
            .await
        }
        "music" => music::discover(connection, request, &source, protected).await,
        kind if crate::books::is_book_kind(kind) => {
            books::discover(connection, request, kind, &source, protected).await
        }
        _ => Ok(None),
    }
}

async fn upgraded(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<Option<Coverage>> {
    let items: Vec<Uuid> = sqlx::query_scalar("SELECT DISTINCT f.item_id FROM import_journal j JOIN acquisitions a ON a.id=j.acquisition_id JOIN media_files f ON f.path=j.destination AND f.fingerprint=j.fingerprint AND f.available WHERE a.request_id=$1 AND j.state='published'")
        .bind(request)
        .fetch_all(&mut *connection)
        .await?;
    let episodes: Vec<EpisodeLink> = sqlx::query_as("SELECT DISTINCT w.season,w.episode,m.item_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id JOIN tv_seasons n ON n.id=e.season_id JOIN request_episodes w ON w.request_id=$1 AND w.season=n.number AND w.episode=e.number WHERE m.item_id=ANY($2)")
        .bind(request)
        .bind(&items)
        .fetch_all(&mut *connection)
        .await?;
    let expected: i64 =
        sqlx::query_scalar("SELECT count(*) FROM request_episodes WHERE request_id=$1")
            .bind(request)
            .fetch_one(connection)
            .await?;
    let covered = episodes
        .iter()
        .map(|link| (link.season, link.episode))
        .collect::<std::collections::HashSet<_>>()
        .len() as i64;
    Ok(Some(Coverage {
        complete: if expected == 0 {
            !items.is_empty()
        } else {
            covered == expected
        },
        items,
        episodes,
    }))
}

pub(crate) async fn link_in(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<Option<bool>> {
    let Some(coverage) = discover(connection, request).await? else {
        return Ok(None);
    };
    sqlx::query("DELETE FROM request_episode_items WHERE request_id=$1")
        .bind(request)
        .execute(&mut *connection)
        .await?;
    if !coverage.episodes.is_empty() {
        let seasons = coverage
            .episodes
            .iter()
            .map(|episode| episode.season)
            .collect::<Vec<_>>();
        let numbers = coverage
            .episodes
            .iter()
            .map(|episode| episode.episode)
            .collect::<Vec<_>>();
        let items = coverage
            .episodes
            .iter()
            .map(|episode| episode.item_id)
            .collect::<Vec<_>>();
        sqlx::query("INSERT INTO request_episode_items(request_id,season,episode,item_id) SELECT $1,* FROM unnest($2::integer[],$3::integer[],$4::uuid[]) ON CONFLICT DO NOTHING")
            .bind(request).bind(seasons).bind(numbers).bind(items).execute(&mut *connection).await?;
    }
    sqlx::query("DELETE FROM request_items WHERE request_id=$1")
        .bind(request)
        .execute(&mut *connection)
        .await?;
    sqlx::query("INSERT INTO request_items(request_id,item_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING")
        .bind(request).bind(coverage.items).execute(connection).await?;
    Ok(Some(coverage.complete))
}

pub(crate) async fn missing_languages(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<Vec<String>> {
    Ok(sqlx::query_scalar("SELECT wanted FROM requests r CROSS JOIN unnest(r.languages) AS wanted WHERE r.id=$1 AND NOT EXISTS(SELECT 1 FROM request_items ri JOIN book_entries b ON b.item_id=ri.item_id JOIN libraries l ON l.id=b.library_id WHERE ri.request_id=r.id AND l.available AND wanted=ANY(b.languages)) ORDER BY array_position(r.languages,wanted)")
        .bind(request)
        .fetch_all(connection)
        .await?)
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct EpisodeState {
    pub season: u32,
    pub episode: u32,
    pub available: bool,
    pub released: bool,
}

impl EpisodeState {
    pub(crate) fn wanted(&self) -> bool {
        !self.available && self.released
    }
}

pub(crate) async fn episode_states(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<Vec<EpisodeState>> {
    let rows: Vec<(i32, i32, bool, bool)> = sqlx::query_as("SELECT e.season,e.episode,EXISTS(SELECT 1 FROM request_episode_items linked JOIN items i ON i.id=linked.item_id JOIN libraries l ON l.id=i.library_id WHERE linked.request_id=e.request_id AND linked.season=e.season AND linked.episode=e.episode AND l.available AND (NOT l.protected OR r.protected) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available AND (r.resolution IS NULL OR video_resolution_class(f.video_resolution)=r.resolution))),(e.air_date IS NULL OR e.air_date<=CURRENT_DATE) FROM request_episodes e JOIN requests r ON r.id=e.request_id WHERE e.request_id=$1 ORDER BY e.season,e.episode")
        .bind(request)
        .fetch_all(connection)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(season, episode, available, released)| EpisodeState {
            season: season as u32,
            episode: episode as u32,
            available,
            released,
        })
        .collect())
}

pub(crate) async fn refresh_in(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<bool> {
    let row: Option<(String, String, Option<String>)> = sqlx::query_as("SELECT kind,status,reason FROM requests WHERE id=$1 AND status IN ('monitoring','available','needs_attention') FOR UPDATE")
        .bind(request).fetch_optional(&mut *connection).await?;
    let Some((kind, status, reason)) = row else {
        return Ok(false);
    };
    let active: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM acquisitions WHERE request_id=$1 AND status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))")
        .bind(request).fetch_one(&mut *connection).await?;
    if active {
        return Ok(false);
    }
    let Some(complete) = link_in(connection, request).await? else {
        return Ok(false);
    };
    if complete {
        if status != "available" {
            super::record_change(connection, request, "available", Some("catalog_matched")).await?;
        }
        return Ok(true);
    }
    if status == "available" {
        super::record_change(
            connection,
            request,
            "needs_attention",
            Some("catalog_media_unavailable"),
        )
        .await?;
    } else if status == "monitoring" {
        let partial: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM request_items WHERE request_id=$1)")
                .bind(request)
                .fetch_one(&mut *connection)
                .await?;
        let languages: bool =
            sqlx::query_scalar("SELECT cardinality(languages)>0 FROM requests WHERE id=$1")
                .bind(request)
                .fetch_one(&mut *connection)
                .await?;
        let next = partial.then_some(if languages {
            "languages_pending"
        } else if kind == "music" || crate::books::is_book_kind(&kind) {
            "media_pending"
        } else {
            "episodes_pending"
        });
        if (partial
            || matches!(
                reason.as_deref(),
                Some("episodes_pending" | "media_pending" | "languages_pending")
            ))
            && reason.as_deref() != next
        {
            super::record_change(connection, request, "monitoring", next).await?;
        }
    }
    Ok(false)
}

pub(crate) async fn refresh(state: &AppState, request: Uuid) -> ApiResult<bool> {
    let mut tx = state.db.begin().await?;
    let complete = refresh_in(&mut tx, request).await?;
    tx.commit().await?;
    Ok(complete)
}

pub(crate) async fn library(state: &AppState, library: Uuid) -> ApiResult<()> {
    let kinds: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT kind FROM library_folders WHERE library_id=$1")
            .bind(library)
            .fetch_all(&state.db)
            .await?;
    if kinds.is_empty() {
        return Ok(());
    }
    let mut cursor = Uuid::nil();
    loop {
        let requests: Vec<Uuid> = sqlx::query_scalar(r#"
            SELECT r.id FROM requests r JOIN libraries target ON target.id=$3 WHERE r.id>$1 AND r.kind=ANY($2) AND (r.protected OR NOT target.protected)
              AND r.status IN ('monitoring','available','needs_attention') AND (
                EXISTS(SELECT 1 FROM request_items ri JOIN items i ON i.id=ri.item_id WHERE ri.request_id=r.id AND i.library_id=$3)
                OR EXISTS(SELECT 1 FROM movie_identifiers m WHERE m.library_id=$3 AND r.source_metadata->'external_ids'->m.namespace->>'id'=m.external_id)
                OR EXISTS(SELECT 1 FROM tv_identifiers t WHERE t.library_id=$3 AND r.source_metadata->'external_ids'->t.namespace->>'id'=t.external_id)
                OR EXISTS(SELECT 1 FROM music_releases m WHERE m.library_id=$3 AND m.external_id::text=r.source_metadata->'reference'->>'id')
                OR EXISTS(SELECT 1 FROM music_release_groups g WHERE g.library_id=$3 AND g.external_id::text=r.source_metadata->'reference'->>'id')
                OR EXISTS(SELECT 1 FROM acquisitions a WHERE a.request_id=r.id AND a.library_id=$3 AND a.status='imported')
                OR EXISTS(SELECT 1 FROM book_entries b CROSS JOIN LATERAL (SELECT r.source_metadata->'fields'->>'title' UNION ALL SELECT jsonb_path_query(r.source_metadata,'$.fields.edition_titles.*')#>>'{}') wanted(title)
                          WHERE b.library_id=$3 AND lower(wanted.title) IN (lower(b.title),lower(b.series)))
                OR r.reason='catalog_media_unavailable'
              ) ORDER BY r.id LIMIT 100
        "#).bind(cursor).bind(&kinds).bind(library).fetch_all(&state.db).await?;
        if requests.is_empty() {
            return Ok(());
        }
        for request in requests {
            refresh(state, request).await?;
            cursor = request;
        }
    }
}
