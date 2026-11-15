use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::{
        discover::{
            DetailsQuery, DiscoverDetails, DiscoverItem, DiscoverPage, DiscoverQuery,
            DiscoverRequest, List, bad_request, patch_details, text, total_pages,
        },
        providers::Reference,
        transport,
    },
};
use axum::http::StatusCode;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const PAGE_SIZE: usize = 24;
const FEED_SIZE: usize = 240;
const LAST_PAGE: u32 = (FEED_SIZE / PAGE_SIZE) as u32;
const CACHE_SECONDS: f64 = 3600.0;
const LISTENBRAINZ: &str = "https://api.listenbrainz.org";

fn identifier(value: &Value) -> Option<String> {
    value
        .as_str()
        .and_then(|id| Uuid::parse_str(id).ok())
        .map(|id| id.to_string())
}

fn album(
    id: String,
    title: String,
    artists: Vec<String>,
    release_type: Option<String>,
    release_date: Option<String>,
) -> DiscoverItem {
    DiscoverItem {
        poster: Some(format!("caa-{id}.jpg")),
        creators: artists,
        format: release_type,
        year: release_date
            .as_deref()
            .and_then(|date| date.get(..4))
            .and_then(|year| year.parse().ok())
            .filter(|year| *year > 0),
        release_date,
        ..DiscoverItem::new(id, "release-group", "music", title)
    }
}

fn deduplicated(items: impl Iterator<Item = DiscoverItem>) -> Vec<DiscoverItem> {
    let mut seen = HashSet::new();
    items.filter(|item| seen.insert(item.id.clone())).collect()
}

fn chart(value: &Value) -> Vec<DiscoverItem> {
    deduplicated(
        value["payload"]["release_groups"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|group| {
                Some(album(
                    identifier(&group["release_group_mbid"])?,
                    text(&group["release_group_name"])?,
                    text(&group["artist_name"]).into_iter().collect(),
                    None,
                    None,
                ))
            }),
    )
}

fn fresh(value: &Value, upcoming: bool) -> Vec<DiscoverItem> {
    let mut releases: Vec<&Value> = value["payload"]["releases"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|release| {
            matches!(
                release["release_group_primary_type"].as_str(),
                Some("Album" | "EP")
            )
        })
        .collect();
    releases.sort_by(|left, right| {
        let dates = left["release_date"]
            .as_str()
            .cmp(&right["release_date"].as_str());
        let listens = right["listen_count"]
            .as_u64()
            .cmp(&left["listen_count"].as_u64());
        if upcoming {
            dates.then(listens)
        } else {
            listens.then(dates.reverse())
        }
    });
    deduplicated(releases.into_iter().filter_map(|release| {
        Some(album(
            identifier(&release["release_group_mbid"])?,
            text(&release["release_name"])?,
            text(&release["artist_credit_name"]).into_iter().collect(),
            text(&release["release_group_primary_type"]),
            text(&release["release_date"]),
        ))
    }))
}

fn search(value: &Value) -> Vec<DiscoverItem> {
    deduplicated(
        value["release-groups"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|group| {
                Some(album(
                    identifier(&group["id"])?,
                    text(&group["title"])?,
                    group["artist-credit"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|credit| text(&credit["name"]))
                        .take(3)
                        .collect(),
                    text(&group["primary-type"]),
                    text(&group["first-release-date"]),
                ))
            }),
    )
}

fn lookup(input: &DiscoverQuery) -> Result<transport::Feed<'static>, &'static str> {
    if input.genre.is_some()
        || input.year.is_some()
        || input.language.is_some()
        || input.sort.is_some()
    {
        return Err("invalid_discover_filter");
    }
    let page = input.page();
    if page > LAST_PAGE {
        return Err("invalid_discover_query");
    }
    if let Some(query) = input.search()? {
        return Ok(transport::Feed {
            namespace: "music",
            origin: None,
            path: "/ws/2/release-group",
            parameters: vec![
                ("query", query.to_owned()),
                ("fmt", "json".into()),
                ("limit", PAGE_SIZE.to_string()),
                ("offset", ((page as usize - 1) * PAGE_SIZE).to_string()),
            ],
            body: None,
        });
    }
    let list = input.list()?;
    let (path, parameters) = match list {
        List::New | List::Upcoming => (
            "/1/explore/fresh-releases/",
            vec![
                ("days", if list == List::New { "14" } else { "60" }.into()),
                ("sort", "release_date".into()),
                ("past", (list == List::New).to_string()),
                ("future", (list == List::Upcoming).to_string()),
            ],
        ),
        List::Trending | List::Popular | List::TopRated => (
            "/1/stats/sitewide/release-groups",
            vec![
                (
                    "range",
                    match list {
                        List::Trending => "week",
                        List::Popular => "year",
                        _ => "all_time",
                    }
                    .into(),
                ),
                ("count", FEED_SIZE.to_string()),
            ],
        ),
    };
    Ok(transport::Feed {
        namespace: "music",
        origin: Some(LISTENBRAINZ),
        path,
        parameters,
        body: None,
    })
}

fn decode(value: &Value, searching: bool, list: List, page: u32) -> (Vec<DiscoverItem>, bool) {
    if searching {
        let total = value["count"].as_u64().unwrap_or(0) as usize;
        return (search(value), total > page as usize * PAGE_SIZE);
    }
    let feed = match list {
        List::New => fresh(value, false),
        List::Upcoming => fresh(value, true),
        _ => chart(value),
    };
    let start = (page as usize - 1) * PAGE_SIZE;
    let more = feed.len() > start + PAGE_SIZE;
    (feed.into_iter().skip(start).take(PAGE_SIZE).collect(), more)
}

async fn annotate(
    state: &AppState,
    identity: &auth::Identity,
    items: &mut [DiscoverItem],
) -> ApiResult<()> {
    let ids: Vec<String> = items.iter().map(|item| item.id.clone()).collect();
    let requests: HashMap<String, (Uuid, String)> = sqlx::query_as::<_, (String, Uuid, String)>(
        "SELECT DISTINCT ON (external_id) external_id,id,status FROM requests WHERE provider='musicbrainz:release-group' AND external_id=ANY($1) AND NOT protected AND status NOT IN ('cancelled','rejected') ORDER BY external_id,created_at DESC",
    )
    .bind(&ids)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|(id, request, status)| (id, (request, status)))
    .collect();
    let groups: Vec<Uuid> = ids
        .iter()
        .filter_map(|id| Uuid::parse_str(id).ok())
        .collect();
    let owned: HashSet<String> = sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT g.external_id FROM music_release_groups g JOIN libraries l ON l.id=g.library_id WHERE {} AND l.available AND g.external_id=ANY($4)",
        crate::catalog::ACCESS
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(&groups)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|id| id.to_string())
    .collect();
    for item in items {
        item.in_library = owned.contains(&item.id);
        item.request = requests.get(&item.id).map(|(id, status)| DiscoverRequest {
            id: *id,
            status: status.clone(),
            languages: Vec::new(),
        });
    }
    Ok(())
}

async fn integration(state: &AppState) -> ApiResult<Integration> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE enabled AND kind='musicbrainz' ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "music_provider_required"))
}

pub(crate) async fn browse(
    state: &AppState,
    identity: &auth::Identity,
    input: &DiscoverQuery,
) -> ApiResult<DiscoverPage> {
    let feed = lookup(input).map_err(bad_request)?;
    let searching = input.search().map_err(bad_request)?.is_some();
    let list = input.list().map_err(bad_request)?;
    let integration = integration(state).await?;
    let value = transport::feed(state, &integration, feed, CACHE_SECONDS).await?;
    let page = input.page();
    let (mut items, more) = decode(&value, searching, list, page);
    annotate(state, identity, &mut items).await?;
    Ok(DiscoverPage {
        integration_id: integration.id,
        items,
        page,
        total_pages: total_pages(page, more && page < LAST_PAGE),
    })
}

pub(crate) async fn details(state: &AppState, input: &DetailsQuery) -> ApiResult<DiscoverDetails> {
    let integration = integration(state).await?;
    let reference = Reference {
        entity: "release-group".into(),
        id: input.id.clone(),
        locale: "en".into(),
    };
    let patch = transport::fetch_queued(state, &integration, &reference).await?;
    Ok(patch_details(&patch.fields))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn input(list: &str) -> DiscoverQuery {
        DiscoverQuery {
            kind: "music".into(),
            list: Some(list.into()),
            ..Default::default()
        }
    }

    fn parameter(feed: &transport::Feed, name: &str) -> Option<String> {
        feed.parameters
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| value.clone())
    }

    #[test]
    fn lists_use_listenbrainz_charts_and_fresh_releases() {
        let popular = lookup(&input("popular")).unwrap();
        assert_eq!(popular.origin, Some(LISTENBRAINZ));
        assert_eq!(parameter(&popular, "range").as_deref(), Some("year"));
        assert_eq!(
            parameter(&lookup(&input("top_rated")).unwrap(), "range").as_deref(),
            Some("all_time")
        );
        let upcoming = lookup(&input("upcoming")).unwrap();
        assert_eq!(upcoming.path, "/1/explore/fresh-releases/");
        assert_eq!(parameter(&upcoming, "future").as_deref(), Some("true"));
        assert_eq!(parameter(&upcoming, "past").as_deref(), Some("false"));
        let released = lookup(&input("new")).unwrap();
        assert_eq!(parameter(&released, "days").as_deref(), Some("14"));
        assert_eq!(parameter(&released, "past").as_deref(), Some("true"));
        let mut search = input("trending");
        search.query = Some("radiohead".into());
        search.page = Some(2);
        assert_eq!(
            parameter(&lookup(&search).unwrap(), "offset").as_deref(),
            Some("24")
        );
        let mut filtered = input("trending");
        filtered.genre = Some("rock".into());
        assert!(lookup(&filtered).is_err());
    }

    #[test]
    fn feeds_become_release_groups() {
        let trending = chart(&json!({"payload":{"release_groups":[
            {"release_group_mbid":"21159e3f-172e-43f6-aa7d-8e06a81fea49","release_group_name":"ARIRANG","artist_name":"BTS","listen_count":284182},
            {"release_group_mbid":"21159e3f-172e-43f6-aa7d-8e06a81fea49","release_group_name":"ARIRANG","artist_name":"BTS","listen_count":211727},
            {"release_group_mbid":"not-an-id","release_group_name":"Broken"}
        ]}}));
        assert_eq!(trending.len(), 1);
        assert_eq!(
            trending[0].poster.as_deref(),
            Some("caa-21159e3f-172e-43f6-aa7d-8e06a81fea49.jpg")
        );
        assert_eq!(trending[0].creators, ["BTS"]);
        let feed = json!({"payload":{"releases":[
            {"release_group_mbid":"b5fcf65b-f856-4440-bab7-c80ad53c2a46","release_name":"Works","artist_credit_name":"3kuad","release_group_primary_type":"Album","release_date":"2026-11-01","listen_count":50},
            {"release_group_mbid":"7a1337ca-e703-4212-8a85-7af628409425","release_name":"Defaced Head","artist_credit_name":"Abortive Gasp","release_group_primary_type":"Single","release_date":"2026-11-01","listen_count":90},
            {"release_group_mbid":"0a1337ca-e703-4212-8a85-7af628409425","release_name":"Loud","artist_credit_name":"Band","release_group_primary_type":"EP","release_date":"2026-10-20","listen_count":40}
        ]}});
        let titles =
            |items: Vec<DiscoverItem>| items.into_iter().map(|item| item.title).collect::<Vec<_>>();
        assert_eq!(titles(fresh(&feed, false)), ["Works", "Loud"]);
        assert_eq!(titles(fresh(&feed, true)), ["Loud", "Works"]);
        let releases = fresh(&feed, false);
        assert_eq!(releases[0].year, Some(2026));
        assert_eq!(releases[1].format.as_deref(), Some("EP"));
        let found = search(
            &json!({"release-groups":[{"id":"32e804ba-8e1f-3641-95ed-11b62d0c9157","title":"OK Computer","primary-type":"Album","first-release-date":"1997-05-21","artist-credit":[{"name":"Radiohead"}]}]}),
        );
        assert_eq!(found[0].creators, ["Radiohead"]);
        assert_eq!(found[0].kind, "music");
        assert_eq!(found[0].year, Some(1997));
    }
}
