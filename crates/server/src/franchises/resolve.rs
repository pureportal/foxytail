use super::{
    curated::{self, CURATED, Order, Universe},
    models::{FranchiseKind, FranchiseLink, FranchiseSummary, WatchOrder, WatchOrderGroup},
};
use crate::{AppState, auth::Identity, catalog, error::ApiResult, movies, television};
use chrono::{NaiveDate, Utc};
use std::collections::{HashMap, HashSet};

struct Owned {
    pub watched: bool,
    pub started: bool,
}

#[derive(sqlx::FromRow)]
pub(super) struct ProviderTitle {
    pub key: String,
    pub title: Option<String>,
    pub release_date: Option<NaiveDate>,
    pub overview: Option<String>,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
}

#[derive(sqlx::FromRow)]
struct Collection {
    provider_id: String,
    name: String,
    overview: Option<String>,
    poster: Option<String>,
    backdrop: Option<String>,
    parts: Vec<String>,
}

pub(super) struct Franchise {
    pub summary: FranchiseSummary,
    pub overview: Option<String>,
    pub parts: Vec<String>,
    pub orders: Vec<WatchOrder>,
    pub related: Vec<FranchiseLink>,
}

pub(super) struct Catalog {
    pub titles: HashMap<String, ProviderTitle>,
    pub franchises: Vec<Franchise>,
}

fn owned_sql() -> String {
    format!(
        "SELECT key,bool_or(watched),bool_or(started) FROM (
            SELECT 'movie:'||(w.external_ids->'tmdb:movie'->>'id') AS key,{movie_watched} AS watched,{movie_started} AS started FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {access} AND {movie_age} AND {movie_present} AND w.external_ids->'tmdb:movie'->>'id' IS NOT NULL
            UNION ALL
            SELECT 'tv:'||(s.external_ids->'tmdb:tv'->>'id'),EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {tv_present}) AND NOT EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {tv_present} AND NOT {tv_watched}),{tv_started} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {series_filter} AND s.external_ids->'tmdb:tv'->>'id' IS NOT NULL
        ) t GROUP BY key",
        access = catalog::ACCESS,
        movie_age = catalog::MOVIE_AGE_ALLOWED,
        movie_watched = movies::catalog::WATCHED,
        movie_started = movies::catalog::STARTED,
        movie_present = movies::catalog::PRESENT,
        tv_present = television::catalog::PRESENT,
        tv_watched = television::catalog::WATCHED,
        tv_started = television::catalog::STARTED,
        series_filter = television::catalog::series_filter(),
    )
}

async fn owned(state: &AppState, identity: &Identity) -> ApiResult<HashMap<String, Owned>> {
    let rows: Vec<(String, bool, bool)> = sqlx::query_as(sqlx::AssertSqlSafe(owned_sql()))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(key, watched, started)| (key, Owned { watched, started }))
        .collect())
}

pub(super) fn touched_universes(
    keys: impl Fn(&str) -> bool,
    collections: &HashSet<String>,
) -> Vec<&'static Universe> {
    CURATED
        .universes
        .iter()
        .filter(|universe| {
            universe.titles().any(&keys)
                || universe
                    .collections
                    .iter()
                    .any(|id| collections.contains(id))
        })
        .collect()
}

fn released(title: Option<&ProviderTitle>, today: NaiveDate) -> bool {
    title
        .and_then(|title| title.release_date)
        .is_some_and(|date| date <= today)
}

fn release_order(parts: &[String], titles: &HashMap<String, ProviderTitle>) -> WatchOrder {
    let today = Utc::now().date_naive();
    let mut sorted: Vec<&String> = parts.iter().collect();
    sorted.sort_by_key(|key| {
        let date = titles.get(*key).and_then(|title| title.release_date);
        (date.is_none(), date, *key)
    });
    let (out, upcoming): (Vec<&String>, Vec<&String>) = sorted
        .into_iter()
        .partition(|key| released(titles.get(*key), today));
    let mut groups = vec![WatchOrderGroup {
        label: None,
        parts: out.into_iter().cloned().collect(),
    }];
    if !upcoming.is_empty() {
        groups.push(WatchOrderGroup {
            label: Some("Upcoming".into()),
            parts: upcoming.into_iter().cloned().collect(),
        });
    }
    WatchOrder {
        key: "release".into(),
        label: "Release".into(),
        groups,
    }
}

fn curated_orders(orders: &[Order], parts: &HashSet<&str>) -> Vec<WatchOrder> {
    orders
        .iter()
        .map(|order| WatchOrder {
            key: order.key.clone(),
            label: order.label.clone(),
            groups: order
                .groups
                .iter()
                .map(|group| WatchOrderGroup {
                    label: group.label.clone(),
                    parts: group
                        .titles
                        .iter()
                        .filter(|key| parts.contains(key.as_str()))
                        .cloned()
                        .collect(),
                })
                .filter(|group| !group.parts.is_empty())
                .collect(),
        })
        .filter(|order| {
            order
                .groups
                .iter()
                .map(|group| group.parts.len())
                .sum::<usize>()
                > 1
        })
        .collect()
}

fn draft(
    id: String,
    kind: FranchiseKind,
    name: String,
    (poster, backdrop): (Option<String>, Option<String>),
) -> FranchiseSummary {
    FranchiseSummary {
        id,
        kind,
        name,
        poster,
        backdrop,
        part_count: 0,
        movie_count: 0,
        series_count: 0,
        owned_count: 0,
        watched_count: 0,
        started: false,
    }
}

fn summarize(
    summary: &mut FranchiseSummary,
    parts: &[String],
    owned: &HashMap<String, Owned>,
    titles: &HashMap<String, ProviderTitle>,
) {
    let today = Utc::now().date_naive();
    let counted = || {
        parts
            .iter()
            .filter(|key| owned.contains_key(*key) || released(titles.get(*key), today))
    };
    let earliest = |pick: fn(&ProviderTitle) -> Option<&String>| {
        parts
            .iter()
            .filter_map(|key| titles.get(key))
            .filter(|title| title.release_date.is_some_and(|date| date <= today))
            .min_by_key(|title| title.release_date)
            .and_then(pick)
            .cloned()
    };
    summary.poster = summary
        .poster
        .take()
        .or_else(|| earliest(|title| title.poster.as_ref()));
    summary.backdrop = summary
        .backdrop
        .take()
        .or_else(|| earliest(|title| title.backdrop.as_ref()));
    summary.part_count = counted().count() as u32;
    summary.movie_count = counted().filter(|key| key.starts_with("movie:")).count() as u32;
    summary.series_count = counted().filter(|key| key.starts_with("tv:")).count() as u32;
    summary.owned_count = counted().filter(|key| owned.contains_key(*key)).count() as u32;
    summary.watched_count = counted()
        .filter(|key| owned.get(*key).is_some_and(|owned| owned.watched))
        .count() as u32;
    summary.started = counted().any(|key| owned.get(key).is_some_and(|owned| owned.started));
}

pub(super) async fn load(state: &AppState, identity: &Identity) -> ApiResult<Catalog> {
    let owned = owned(state, identity).await?;
    let movies: Vec<&str> = owned
        .keys()
        .filter_map(|key| key.strip_prefix("movie:"))
        .collect();
    let touched: HashSet<String> = sqlx::query_scalar("SELECT DISTINCT collection_id FROM title_details WHERE provider='tmdb' AND entity='movie' AND collection_id IS NOT NULL AND provider_id=ANY($1)")
        .bind(&movies)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    let universes = touched_universes(|key| owned.contains_key(key), &touched);
    let wanted: Vec<&str> = touched
        .iter()
        .map(String::as_str)
        .chain(
            universes
                .iter()
                .flat_map(|universe| universe.collections.iter().map(String::as_str)),
        )
        .collect();
    let collections: HashMap<String, Collection> = sqlx::query_as::<_, Collection>("SELECT provider_id,name,overview,poster,backdrop,parts FROM tmdb_collections WHERE name IS NOT NULL AND provider_id=ANY($1)")
        .bind(&wanted)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .map(|collection| (collection.provider_id.clone(), collection))
        .collect();
    let mut drafts: Vec<(Franchise, &'static [Order])> = Vec::new();
    for id in &touched {
        let Some(collection) = collections.get(id) else {
            continue;
        };
        let related = universes
            .iter()
            .filter(|universe| universe.collections.contains(id))
            .map(|universe| FranchiseLink {
                id: format!("universe-{}", universe.slug),
                kind: FranchiseKind::Universe,
                name: universe.name.clone(),
            })
            .collect();
        drafts.push((
            Franchise {
                summary: draft(
                    format!("collection-{id}"),
                    FranchiseKind::Collection,
                    collection.name.clone(),
                    (collection.poster.clone(), collection.backdrop.clone()),
                ),
                overview: collection.overview.clone(),
                parts: collection.parts.clone(),
                orders: Vec::new(),
                related,
            },
            curated::collection_orders(id),
        ));
    }
    for universe in universes {
        let mut seen = HashSet::new();
        let parts: Vec<String> = universe
            .titles()
            .map(str::to_owned)
            .chain(
                universe
                    .collections
                    .iter()
                    .filter_map(|id| collections.get(id))
                    .flat_map(|collection| collection.parts.iter().cloned()),
            )
            .filter(|key| seen.insert(key.clone()))
            .collect();
        let related = universe
            .collections
            .iter()
            .filter_map(|id| collections.get(id))
            .map(|collection| FranchiseLink {
                id: format!("collection-{}", collection.provider_id),
                kind: FranchiseKind::Collection,
                name: collection.name.clone(),
            })
            .collect();
        drafts.push((
            Franchise {
                summary: draft(
                    format!("universe-{}", universe.slug),
                    FranchiseKind::Universe,
                    universe.name.clone(),
                    (None, None),
                ),
                overview: None,
                parts,
                orders: Vec::new(),
                related,
            },
            universe.orders.as_slice(),
        ));
    }
    let keys: Vec<&str> = drafts
        .iter()
        .flat_map(|(franchise, _)| franchise.parts.iter().map(String::as_str))
        .collect();
    let titles: HashMap<String, ProviderTitle> = sqlx::query_as::<_, ProviderTitle>("SELECT entity||':'||provider_id AS key,title,release_date,overview,poster,backdrop FROM tmdb_titles WHERE title IS NOT NULL AND entity||':'||provider_id=ANY($1)")
        .bind(&keys)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .map(|title| (title.key.clone(), title))
        .collect();
    let franchises = drafts
        .into_iter()
        .filter_map(|(mut franchise, curated)| {
            franchise
                .parts
                .retain(|key| titles.contains_key(key) || owned.contains_key(key));
            if franchise.parts.len() < 2 {
                return None;
            }
            let present: HashSet<&str> = franchise.parts.iter().map(String::as_str).collect();
            franchise.orders = std::iter::once(release_order(&franchise.parts, &titles))
                .chain(curated_orders(curated, &present))
                .collect();
            summarize(&mut franchise.summary, &franchise.parts, &owned, &titles);
            Some(franchise)
        })
        .collect();
    Ok(Catalog { titles, franchises })
}

pub(crate) async fn dated_parts(
    state: &AppState,
    id: &str,
) -> ApiResult<Option<Vec<(String, String)>>> {
    let (collections, universe): (Vec<String>, Option<&Universe>) =
        if let Some(collection) = id.strip_prefix("collection-") {
            (vec![collection.to_owned()], None)
        } else if let Some(slug) = id.strip_prefix("universe-") {
            let Some(universe) = CURATED
                .universes
                .iter()
                .find(|universe| universe.slug == slug)
            else {
                return Ok(None);
            };
            (universe.collections.clone(), Some(universe))
        } else {
            return Ok(None);
        };
    let stored: Vec<Vec<String>> = sqlx::query_scalar(
        "SELECT parts FROM tmdb_collections WHERE name IS NOT NULL AND provider_id=ANY($1)",
    )
    .bind(&collections)
    .fetch_all(&state.db)
    .await?;
    if universe.is_none() && stored.is_empty() {
        return Ok(None);
    }
    let mut seen = HashSet::new();
    let keys: Vec<String> = universe
        .into_iter()
        .flat_map(Universe::titles)
        .map(str::to_owned)
        .chain(stored.into_iter().flatten())
        .filter(|key| seen.insert(key.clone()))
        .collect();
    let dated: Vec<(String, String)> = sqlx::query_as("SELECT entity||':'||provider_id,title FROM tmdb_titles WHERE title IS NOT NULL AND release_date IS NOT NULL AND entity||':'||provider_id=ANY($1) ORDER BY release_date,entity,provider_id")
        .bind(&keys)
        .fetch_all(&state.db)
        .await?;
    Ok(Some(dated))
}
