use super::reference;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{Integration, indexer::monitor},
    metadata::{
        discover,
        providers::Patch,
        search::{models::ProviderRequestInput, scopes},
        transport,
    },
    requests::{
        creation::{self, ResolvedRequest},
        scope::{ExpectedEpisode, RequestScope},
    },
};
use chrono::{DateTime, NaiveDate, Utc};
use serde_json::json;
use std::{collections::BTreeMap, time::Duration};
use uuid::Uuid;

const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const RECENT_SEASONS: usize = 2;

const MISSING: &str = "SELECT t.season,t.episode,t.provider_id,t.title,t.air_date FROM tracked_episodes t
    WHERE t.tmdb_id=$1 AND t.season>0 AND t.air_date>=$3::date
      AND NOT EXISTS(SELECT 1 FROM tv_identifiers known JOIN tv_episodes e ON e.series_id=known.series_id JOIN tv_seasons n ON n.id=e.season_id JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id JOIN libraries l ON l.id=i.library_id JOIN media_files f ON f.item_id=i.id
                     WHERE known.namespace='tmdb:tv' AND known.external_id=t.tmdb_id AND n.number=t.season AND e.number=t.episode AND l.available AND NOT l.protected AND f.available)
      AND NOT EXISTS(SELECT 1 FROM request_episodes e JOIN requests r ON r.id=e.request_id
                     WHERE r.provider='tmdb:tv' AND r.external_id=t.tmdb_id AND NOT r.protected AND NOT r.upgrade AND r.resolution IS NULL AND e.season=t.season
                       AND CASE WHEN r.status IN ('cancelled','rejected') THEN r.updated_at>=$3
                                ELSE e.episode=t.episode AND (r.scope->>'type'<>'season' OR EXISTS(SELECT 1 FROM request_interests i WHERE i.request_id=r.id AND i.profile_id=$2)
                                     OR EXISTS(SELECT 1 FROM audit_events x JOIN profiles p ON p.account_id=x.account_id WHERE x.action='request_withdrawn' AND x.object_id=r.id AND p.id=$2)) END)
    ORDER BY t.season,t.episode";

struct Tracked {
    tmdb_id: String,
    kind: String,
    title: String,
    source: Patch,
}

struct Follower {
    profile: Uuid,
    admin: bool,
    since: DateTime<Utc>,
}

pub(crate) async fn run(state: &AppState) -> anyhow::Result<Option<Duration>> {
    sqlx::query("DELETE FROM tracked_series t WHERE NOT EXISTS(SELECT 1 FROM followed_series f WHERE f.tmdb_id=t.tmdb_id)")
        .execute(&state.db)
        .await?;
    let tracked: Vec<(String, String)> = sqlx::query_as(
        "SELECT tmdb_id,kind FROM tracked_series ORDER BY refreshed_at NULLS FIRST,tmdb_id",
    )
    .fetch_all(&state.db)
    .await?;
    if tracked.is_empty() {
        return Ok(None);
    }
    let integration = match discover::tmdb_integration(state).await {
        Ok(integration) => integration,
        Err(ApiError(_, code)) => {
            sqlx::query("UPDATE followed_series SET error_code=$1")
                .bind(code)
                .execute(&state.db)
                .await?;
            return Ok(Some(INTERVAL));
        }
    };
    for (tmdb_id, kind) in tracked {
        if let Err(ApiError(_, code)) = follow_up(state, &integration, &tmdb_id, kind).await {
            sqlx::query("UPDATE followed_series SET error_code=$2 WHERE tmdb_id=$1")
                .bind(&tmdb_id)
                .bind(code)
                .execute(&state.db)
                .await?;
            if matches!(code, "provider_rate_limited" | "provider_cooling_down") {
                break;
            }
        }
    }
    Ok(Some(INTERVAL))
}

async fn follow_up(
    state: &AppState,
    integration: &Integration,
    tmdb_id: &str,
    kind: String,
) -> ApiResult<()> {
    let tracked = refresh(state, integration, tmdb_id, kind).await?;
    let followers: Vec<(Uuid, bool, DateTime<Utc>)> = sqlx::query_as("SELECT f.profile_id,a.admin,f.created_at FROM followed_series f JOIN profiles p ON p.id=f.profile_id JOIN accounts a ON a.id=p.account_id WHERE f.tmdb_id=$1 AND NOT a.child ORDER BY f.created_at,f.profile_id")
        .bind(tmdb_id)
        .fetch_all(&state.db)
        .await?;
    for (profile, admin, since) in followers {
        let follower = Follower {
            profile,
            admin,
            since,
        };
        let error = request_missing(state, &tracked, &follower)
            .await
            .err()
            .map(|ApiError(_, code)| code);
        sqlx::query("UPDATE followed_series SET error_code=$3 WHERE profile_id=$1 AND tmdb_id=$2")
            .bind(profile)
            .bind(tmdb_id)
            .bind(error)
            .execute(&state.db)
            .await?;
    }
    Ok(())
}

fn recent_seasons(source: &Patch) -> Vec<u32> {
    let mut numbers: Vec<u32> = source.fields["seasons"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|season| season["number"].as_u64())
        .filter_map(|number| u32::try_from(number).ok())
        .filter(|number| *number > 0)
        .collect();
    numbers.sort_unstable();
    numbers.split_off(numbers.len().saturating_sub(RECENT_SEASONS))
}

async fn refresh(
    state: &AppState,
    integration: &Integration,
    tmdb_id: &str,
    kind: String,
) -> ApiResult<Tracked> {
    let source = transport::fetch_queued(state, integration, &reference(tmdb_id)).await?;
    let mut episodes: Vec<ExpectedEpisode> = Vec::new();
    for season in recent_seasons(&source) {
        let input = ProviderRequestInput {
            integration_id: integration.id,
            reference: reference(tmdb_id),
            kind: kind.clone(),
            scope: RequestScope::Season { season },
            protected: false,
            languages: Vec::new(),
            resolution: None,
        };
        match scopes::resolve(state, integration, &input, &source).await {
            Err(ApiError(_, "provider_episode_unavailable")) => {}
            announced => episodes.extend(announced?),
        }
    }
    let mut tx = state.db.begin().await?;
    let title: String = sqlx::query_scalar("UPDATE tracked_series SET title=coalesce($2,title),source=$3,refreshed_at=now() WHERE tmdb_id=$1 RETURNING title")
        .bind(tmdb_id)
        .bind(discover::text(&source.fields["title"]))
        .bind(json!(source))
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM tracked_episodes WHERE tmdb_id=$1")
        .bind(tmdb_id)
        .execute(&mut *tx)
        .await?;
    for episode in &episodes {
        sqlx::query("INSERT INTO tracked_episodes(tmdb_id,season,episode,provider_id,title,air_date) VALUES($1,$2,$3,$4,$5,$6)")
            .bind(tmdb_id)
            .bind(episode.season as i32)
            .bind(episode.episode as i32)
            .bind(&episode.provider_id)
            .bind(&episode.title)
            .bind(episode.air_date)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Tracked {
        tmdb_id: tmdb_id.to_owned(),
        kind,
        title,
        source,
    })
}

type MissingEpisode = (i32, i32, Option<String>, Option<String>, Option<NaiveDate>);

async fn request_missing(
    state: &AppState,
    tracked: &Tracked,
    follower: &Follower,
) -> ApiResult<()> {
    let missing: Vec<MissingEpisode> = sqlx::query_as(MISSING)
        .bind(&tracked.tmdb_id)
        .bind(follower.profile)
        .bind(follower.since)
        .fetch_all(&state.db)
        .await?;
    let mut seasons: BTreeMap<u32, Vec<ExpectedEpisode>> = BTreeMap::new();
    for (season, episode, provider_id, title, air_date) in missing {
        seasons
            .entry(season as u32)
            .or_default()
            .push(ExpectedEpisode {
                season: season as u32,
                episode: episode as u32,
                provider_id,
                title,
                air_date,
            });
    }
    for (season, episodes) in seasons {
        let request = ResolvedRequest {
            title: tracked.title.clone(),
            kind: tracked.kind.clone(),
            protected: false,
            scope: RequestScope::Season { season },
            source: Some(tracked.source.clone()),
            episodes,
            languages: Vec::new(),
            resolution: None,
            upgrade_files: Vec::new(),
        };
        let mut tx = state.db.begin().await?;
        let created =
            creation::create_or_extend(&mut tx, follower.profile, follower.admin, &request).await?;
        monitor::automate(&mut tx, created.id).await?;
        tx.commit().await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn source(seasons: Value) -> Patch {
        serde_json::from_value(json!({
            "provider": "tmdb",
            "reference": {"entity": "tv", "id": "42", "locale": "en-US"},
            "fields": {"title": "Severance", "seasons": seasons},
            "external_ids": {},
            "fetched_at": "2026-01-01T00:00:00Z",
            "attribution": "TMDB"
        }))
        .unwrap()
    }

    #[test]
    fn only_the_latest_seasons_are_checked() {
        let seasons = json!([{"number":0},{"number":3},{"number":1},{"number":2}]);
        assert_eq!(recent_seasons(&source(seasons)), vec![2, 3]);
        assert_eq!(recent_seasons(&source(json!([{"number":1}]))), vec![1]);
        assert!(recent_seasons(&source(json!([{"number":0}]))).is_empty());
        assert!(recent_seasons(&source(Value::Null)).is_empty());
    }
}
