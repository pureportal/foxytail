use super::{Coverage, EpisodeLink, identities};
use crate::{error::ApiResult, metadata::providers::Patch, requests::scope::RequestScope};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Clone, Copy)]
pub(super) struct Wanted<'a> {
    pub kind: &'a str,
    pub scope: &'a RequestScope,
    pub source: &'a Patch,
    pub protected: bool,
    pub resolution: Option<i16>,
}

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    wanted: &Wanted<'_>,
) -> ApiResult<Option<Coverage>> {
    let Wanted {
        kind,
        scope,
        source,
        protected,
        resolution,
    } = *wanted;
    let Some(ids) = identities::matching(source, &["tv", "anime"]) else {
        return Ok(None);
    };
    let expected: i64 =
        sqlx::query_scalar("SELECT count(*) FROM request_episodes WHERE request_id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    if expected == 0 {
        return Ok(None);
    }
    let absolute =
        source.provider == "anilist" || matches!(scope, RequestScope::AbsoluteEpisode { .. });
    let episodes:Vec<EpisodeLink>=sqlx::query_as(r#"
        WITH expected(namespace,external_id) AS (SELECT * FROM unnest($2::text[],$3::text[])),
        matching AS (SELECT DISTINCT known.series_id FROM tv_identifiers known JOIN expected USING(namespace,external_id))
        SELECT wanted.season,wanted.episode,m.item_id FROM matching candidate
        JOIN tv_series series ON series.id=candidate.series_id
        JOIN tv_episodes e ON e.series_id=series.id LEFT JOIN tv_seasons n ON n.id=e.season_id
        JOIN request_episodes wanted ON wanted.request_id=$1 AND
             CASE WHEN $4 THEN e.absolute_number=wanted.episode ELSE n.number=wanted.season AND e.number=wanted.episode END
        JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id
        JOIN libraries l ON l.id=i.library_id
        WHERE series.kind=$5 AND i.kind=$5 AND l.available AND (NOT l.protected OR $7)
          AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available
                     AND ($8::smallint IS NULL OR video_resolution_class(f.video_resolution)=$8))
          AND NOT EXISTS(SELECT 1 FROM tv_identifiers known JOIN expected identity ON identity.namespace=known.namespace
                         WHERE known.series_id=series.id AND known.external_id<>identity.external_id)
          AND NOT EXISTS(SELECT 1 FROM tv_episode_metadata metadata WHERE metadata.episode_id=e.id AND metadata.item_id=i.id
                         AND $6='tmdb' AND wanted.provider_id IS NOT NULL
                         AND metadata.metadata->'external_ids'->'tmdb:episode'->>'id' IS NOT NULL
                         AND metadata.metadata->'external_ids'->'tmdb:episode'->>'id'<>wanted.provider_id)
        ORDER BY wanted.season,wanted.episode,i.id FOR SHARE OF l
    "#).bind(request).bind(ids.namespaces).bind(ids.values).bind(absolute).bind(kind).bind(&source.provider).bind(protected).bind(resolution).fetch_all(connection).await?;
    let positions = episodes
        .iter()
        .map(|link| (link.season, link.episode))
        .collect::<HashSet<_>>();
    let items = episodes
        .iter()
        .map(|link| link.item_id)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    Ok(Some(Coverage {
        items,
        complete: positions.len() as i64 == expected,
        episodes,
    }))
}
