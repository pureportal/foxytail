use super::{Coverage, EpisodeLink};
use crate::{error::ApiResult, requests::scope::RequestScope};
use std::collections::HashSet;
use uuid::Uuid;

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    kind: &str,
    scope: &RequestScope,
    protected: bool,
) -> ApiResult<Option<Coverage>> {
    if !matches!(kind, "series" | "anime") {
        return Ok(None);
    }
    let expected: i64 =
        sqlx::query_scalar("SELECT count(*) FROM request_episodes WHERE request_id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    if expected == 0 {
        return Ok(None);
    }
    let episodes: Vec<EpisodeLink> = sqlx::query_as(r#"
        SELECT wanted.season,wanted.episode,i.id AS item_id FROM acquisitions a
        JOIN import_journal j ON j.acquisition_id=a.id AND j.state='published' AND j.asset_kind='media'
        JOIN media_files f ON f.path=j.destination AND f.fingerprint=j.fingerprint AND f.available
        JOIN items i ON i.id=f.item_id AND i.library_id=a.library_id
        JOIN libraries l ON l.id=i.library_id
        JOIN tv_episode_items mapping ON mapping.item_id=i.id
        JOIN tv_episodes e ON e.id=mapping.episode_id
        LEFT JOIN tv_seasons n ON n.id=e.season_id
        JOIN request_episodes wanted ON wanted.request_id=a.request_id AND
             CASE WHEN $2 THEN e.absolute_number=wanted.episode ELSE n.number=wanted.season AND e.number=wanted.episode END
        WHERE a.request_id=$1 AND a.status='imported' AND l.available AND (NOT l.protected OR $4) AND i.kind=$3
        ORDER BY wanted.season,wanted.episode,i.id FOR SHARE OF l
    "#).bind(request).bind(matches!(scope, RequestScope::AbsoluteEpisode { .. })).bind(kind).bind(protected).fetch_all(connection).await?;
    let positions: HashSet<_> = episodes
        .iter()
        .map(|episode| (episode.season, episode.episode))
        .collect();
    let items: HashSet<_> = episodes.iter().map(|episode| episode.item_id).collect();
    Ok(Some(Coverage {
        complete: positions.len() as i64 == expected,
        items: items.into_iter().collect(),
        episodes,
    }))
}
