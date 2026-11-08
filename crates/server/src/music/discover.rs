use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::{discover::DiscoverRequest, transport},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const PAGE_SIZE: usize = 24;
const FEED_SIZE: usize = 240;
const CACHE_SECONDS: f64 = 3600.0;
const LISTENBRAINZ: &str = "https://api.listenbrainz.org";

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum MusicList {
    #[default]
    Trending,
    Popular,
    New,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct MusicDiscoverQuery {
    #[serde(default)]
    pub list: MusicList,
    #[serde(default)]
    pub query: String,
    pub page: Option<u32>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct MusicDiscoverItem {
    pub id: String,
    pub entity: String,
    pub title: String,
    pub artists: Vec<String>,
    pub release_type: Option<String>,
    pub release_date: Option<String>,
    pub year: Option<u16>,
    pub poster: String,
    pub listens: Option<u64>,
    pub in_library: bool,
    pub request: Option<DiscoverRequest>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct MusicDiscoverPage {
    pub integration_id: Uuid,
    pub items: Vec<MusicDiscoverItem>,
    pub page: u32,
    pub next_page: Option<u32>,
}

fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty() && text.len() <= 300 && !text.chars().any(char::is_control))
        .map(str::to_owned)
}

fn identifier(value: &Value) -> Option<String> {
    value
        .as_str()
        .and_then(|id| Uuid::parse_str(id).ok())
        .map(|id| id.to_string())
}

fn year(date: Option<&str>) -> Option<u16> {
    date?.get(..4)?.parse::<u16>().ok().filter(|year| *year > 0)
}

fn item(
    id: String,
    title: String,
    artists: Vec<String>,
    release_type: Option<String>,
    release_date: Option<String>,
    listens: Option<u64>,
) -> MusicDiscoverItem {
    MusicDiscoverItem {
        poster: format!("caa-{id}.jpg"),
        id,
        entity: "release-group".into(),
        title,
        artists,
        year: year(release_date.as_deref()),
        release_type,
        release_date,
        listens,
        in_library: false,
        request: None,
    }
}

fn deduplicated(items: impl Iterator<Item = MusicDiscoverItem>) -> Vec<MusicDiscoverItem> {
    let mut seen = HashSet::new();
    items.filter(|item| seen.insert(item.id.clone())).collect()
}

fn chart(value: &Value) -> Vec<MusicDiscoverItem> {
    deduplicated(
        value["payload"]["release_groups"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|group| {
                Some(item(
                    identifier(&group["release_group_mbid"])?,
                    text(&group["release_group_name"])?,
                    text(&group["artist_name"]).into_iter().collect(),
                    None,
                    None,
                    group["listen_count"].as_u64(),
                ))
            }),
    )
}

fn fresh(value: &Value) -> Vec<MusicDiscoverItem> {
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
        right["listen_count"]
            .as_u64()
            .cmp(&left["listen_count"].as_u64())
            .then_with(|| {
                right["release_date"]
                    .as_str()
                    .cmp(&left["release_date"].as_str())
            })
    });
    deduplicated(releases.into_iter().filter_map(|release| {
        Some(item(
            identifier(&release["release_group_mbid"])?,
            text(&release["release_name"])?,
            text(&release["artist_credit_name"]).into_iter().collect(),
            text(&release["release_group_primary_type"]),
            text(&release["release_date"]),
            release["listen_count"].as_u64(),
        ))
    }))
}

fn search(value: &Value) -> Vec<MusicDiscoverItem> {
    deduplicated(
        value["release-groups"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|group| {
                Some(item(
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
                    None,
                ))
            }),
    )
}

fn lookup(list: MusicList, query: &str, page: u32) -> transport::Feed<'static> {
    if !query.is_empty() {
        return transport::Feed {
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
        };
    }
    match list {
        MusicList::New => transport::Feed {
            namespace: "music",
            origin: Some(LISTENBRAINZ),
            path: "/1/explore/fresh-releases/",
            parameters: vec![
                ("days", "30".into()),
                ("sort", "release_date".into()),
                ("past", "true".into()),
                ("future", "false".into()),
            ],
            body: None,
        },
        MusicList::Trending | MusicList::Popular => transport::Feed {
            namespace: "music",
            origin: Some(LISTENBRAINZ),
            path: "/1/stats/sitewide/release-groups",
            parameters: vec![
                (
                    "range",
                    if list == MusicList::Trending {
                        "week"
                    } else {
                        "year"
                    }
                    .into(),
                ),
                ("count", FEED_SIZE.to_string()),
            ],
            body: None,
        },
    }
}

async fn annotate(
    state: &AppState,
    identity: &auth::Identity,
    items: &mut [MusicDiscoverItem],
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
    .bind(identity.admin)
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
        });
    }
    Ok(())
}

#[utoipa::path(get, path = "/api/v1/music/discover", operation_id = "music_discover", tag = "music", params(MusicDiscoverQuery), responses((status = 200, body = MusicDiscoverPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn discover(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<MusicDiscoverQuery>,
) -> ApiResult<Json<MusicDiscoverPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let query = input.query.trim();
    let page = input.page.unwrap_or(1);
    if query.chars().count() > 200
        || query.chars().any(char::is_control)
        || !(1..=(FEED_SIZE / PAGE_SIZE) as u32).contains(&page)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_discover_query"));
    }
    let integration: Integration = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE enabled AND kind='musicbrainz' ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "music_provider_required"))?;
    let value = transport::feed(
        &state,
        &integration,
        lookup(input.list, query, page),
        CACHE_SECONDS,
    )
    .await?;
    let (mut items, more) = if query.is_empty() {
        let feed = if input.list == MusicList::New {
            fresh(&value)
        } else {
            chart(&value)
        };
        let start = (page as usize - 1) * PAGE_SIZE;
        let more = feed.len() > start + PAGE_SIZE;
        (
            feed.into_iter()
                .skip(start)
                .take(PAGE_SIZE)
                .collect::<Vec<_>>(),
            more,
        )
    } else {
        let total = value["count"].as_u64().unwrap_or(0) as usize;
        (search(&value), total > page as usize * PAGE_SIZE)
    };
    annotate(&state, &identity, &mut items).await?;
    let last = (FEED_SIZE / PAGE_SIZE) as u32;
    Ok(Json(MusicDiscoverPage {
        integration_id: integration.id,
        items,
        page,
        next_page: (more && page < last).then_some(page + 1),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn charts_fresh_releases_and_searches_become_release_groups() {
        let trending = chart(&json!({"payload":{"release_groups":[
            {"release_group_mbid":"21159e3f-172e-43f6-aa7d-8e06a81fea49","release_group_name":"ARIRANG","artist_name":"BTS","listen_count":284182},
            {"release_group_mbid":"21159e3f-172e-43f6-aa7d-8e06a81fea49","release_group_name":"ARIRANG","artist_name":"BTS","listen_count":211727},
            {"release_group_mbid":"not-an-id","release_group_name":"Broken"}
        ]}}));
        assert_eq!(trending.len(), 1);
        assert_eq!(
            trending[0].poster,
            "caa-21159e3f-172e-43f6-aa7d-8e06a81fea49.jpg"
        );
        assert_eq!(trending[0].listens, Some(284182));
        let releases = fresh(&json!({"payload":{"releases":[
            {"release_group_mbid":"b5fcf65b-f856-4440-bab7-c80ad53c2a46","release_name":"Works","artist_credit_name":"3kuad","release_group_primary_type":"Album","release_date":"2026-11-01","listen_count":3},
            {"release_group_mbid":"7a1337ca-e703-4212-8a85-7af628409425","release_name":"Defaced Head","artist_credit_name":"Abortive Gasp","release_group_primary_type":"Single","release_date":"2026-11-01","listen_count":90},
            {"release_group_mbid":"0a1337ca-e703-4212-8a85-7af628409425","release_name":"Loud","artist_credit_name":"Band","release_group_primary_type":"EP","release_date":"2026-10-20","listen_count":40}
        ]}}));
        assert_eq!(
            releases
                .iter()
                .map(|item| item.title.as_str())
                .collect::<Vec<_>>(),
            ["Loud", "Works"]
        );
        assert_eq!(releases[1].year, Some(2026));
        let found = search(
            &json!({"release-groups":[{"id":"32e804ba-8e1f-3641-95ed-11b62d0c9157","title":"OK Computer","primary-type":"Album","first-release-date":"1997-05-21","artist-credit":[{"name":"Radiohead"}]}]}),
        );
        assert_eq!(found[0].artists, ["Radiohead"]);
        assert_eq!(found[0].release_type.as_deref(), Some("Album"));
        assert_eq!(
            lookup(MusicList::Popular, "", 1).parameters[0],
            ("range", "year".into())
        );
        assert_eq!(lookup(MusicList::New, "", 1).origin, Some(LISTENBRAINZ));
        assert_eq!(
            lookup(MusicList::Trending, "radiohead", 2).parameters[3],
            ("offset", "24".into())
        );
    }
}
