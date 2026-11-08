use super::models::BookCategory;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{discover::DiscoverRequest, transport},
    security,
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use uuid::Uuid;

const PAGE_SIZE: u32 = 24;
const CACHE_SECONDS: f64 = 3600.0;
const FIELDS: &str = "key,title,author_name,first_publish_year,cover_i";

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct BookDiscoverQuery {
    pub category: BookCategory,
    #[serde(default)]
    pub query: String,
    pub page: Option<u32>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct BookDiscoverItem {
    pub id: String,
    pub entity: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<u16>,
    pub poster: Option<String>,
    pub in_library: bool,
    pub request: Option<DiscoverRequest>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct BookDiscoverPage {
    pub integration_id: Uuid,
    pub provider: String,
    pub items: Vec<BookDiscoverItem>,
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

fn year(value: &Value) -> Option<u16> {
    value
        .as_u64()
        .filter(|year| (1..=9999).contains(year))
        .map(|year| year as u16)
}

fn open_library(value: &Value) -> Vec<BookDiscoverItem> {
    value["docs"]
        .as_array()
        .or_else(|| value["works"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|work| {
            let id = work["key"].as_str()?.strip_prefix("/works/")?.to_owned();
            Some(BookDiscoverItem {
                id,
                entity: "work".into(),
                title: text(&work["title"])?,
                authors: work["author_name"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(text)
                    .take(3)
                    .collect(),
                year: year(&work["first_publish_year"]),
                poster: work["cover_i"]
                    .as_i64()
                    .filter(|cover| *cover > 0)
                    .map(|cover| format!("openlibrary-{cover}.jpg")),
                in_library: false,
                request: None,
            })
        })
        .filter(|item| {
            crate::metadata::providers::Reference {
                entity: "work".into(),
                id: item.id.clone(),
                locale: "en".into(),
            }
            .validate("openlibrary")
            .is_ok()
        })
        .collect()
}

fn anilist(value: &Value) -> Vec<BookDiscoverItem> {
    value["data"]["Page"]["media"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|media| media["isAdult"] == false && media["type"] == "MANGA")
        .filter_map(|media| {
            let title = ["english", "romaji", "native"]
                .iter()
                .find_map(|key| text(&media["title"][*key]))?;
            Some(BookDiscoverItem {
                id: media["id"]
                    .as_u64()
                    .filter(|id| *id <= i32::MAX as u64)?
                    .to_string(),
                entity: "manga".into(),
                title,
                authors: media["staff"]["edges"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|edge| {
                        edge["role"]
                            .as_str()
                            .is_some_and(|role| role.to_ascii_lowercase().starts_with("story"))
                    })
                    .filter_map(|edge| text(&edge["node"]["name"]["full"]))
                    .take(2)
                    .collect(),
                year: year(&media["startDate"]["year"]),
                poster: media["coverImage"]["extraLarge"]
                    .as_str()
                    .and_then(|url| url.strip_prefix(crate::metadata::providers::ANILIST_COVERS))
                    .map(|name| format!("anilist-{name}"))
                    .filter(|file| crate::metadata::discover::valid_image_file(file)),
                in_library: false,
                request: None,
            })
        })
        .collect()
}

async fn fetch(
    state: &AppState,
    integration: &Integration,
    request: (&str, Vec<(&'static str, String)>, Option<Value>),
) -> ApiResult<Value> {
    let (path, parameters, body) = request;
    let hash = security::digest(&json!(["books", path, parameters, body]).to_string());
    let signature = integration.configuration_signature();
    let cached: Option<Value> = sqlx::query_scalar("SELECT results FROM provider_search_cache WHERE integration_id=$1 AND query_hash=$2 AND configuration_signature=$3 AND expires_at>now()")
        .bind(integration.id).bind(&hash).bind(&signature).fetch_optional(&state.db).await?;
    if let Some(cached) = cached {
        return Ok(cached);
    }
    transport::wait_for_slot(state, integration).await?;
    let (client, mut url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let builder = match body {
        Some(body) => client.post(url).json(&body),
        None => {
            url.set_path(path);
            client.get(url).query(&parameters)
        }
    };
    let response = match builder.send().await {
        Ok(response) => response,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    transport::check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    transport::success(state, integration).await?;
    sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+$4*interval '1 second',$5) ON CONFLICT(integration_id,query_hash) DO UPDATE SET results=excluded.results,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
        .bind(integration.id).bind(hash).bind(&value).bind(CACHE_SECONDS).bind(&signature).execute(&state.db).await?;
    Ok(value)
}

fn lookup(
    category: BookCategory,
    query: &str,
    page: u32,
) -> (&'static str, Vec<(&'static str, String)>, Option<Value>) {
    if category == BookCategory::Manga {
        let (sort, filter) = if query.is_empty() {
            ("TRENDING_DESC", "")
        } else {
            ("SEARCH_MATCH", ", search: $search")
        };
        let document = format!(
            "query ($search: String, $page: Int) {{ Page(page: $page, perPage: {PAGE_SIZE}) {{ pageInfo {{ hasNextPage }} media(type: MANGA, isAdult: false, sort: {sort}{filter}) {{ id type isAdult title {{ english romaji native }} startDate {{ year }} coverImage {{ extraLarge }} staff(perPage: 3) {{ edges {{ role node {{ name {{ full }} }} }} }} }} }} }}"
        );
        let variables = if query.is_empty() {
            json!({"page": page})
        } else {
            json!({"page": page, "search": query})
        };
        return (
            "",
            Vec::new(),
            Some(json!({"query": document, "variables": variables})),
        );
    }
    let subject = match category {
        BookCategory::Children => Some("subject_key:juvenile_fiction"),
        BookCategory::Comic => Some("subject_key:graphic_novels"),
        _ => None,
    };
    if query.is_empty() && subject.is_none() {
        return (
            "/trending/weekly.json",
            vec![("limit", PAGE_SIZE.to_string()), ("page", page.to_string())],
            None,
        );
    }
    let mut parameters = vec![
        (
            "q",
            [query, subject.unwrap_or_default()]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" "),
        ),
        ("fields", FIELDS.into()),
        ("limit", PAGE_SIZE.to_string()),
        ("page", page.to_string()),
    ];
    if query.is_empty() {
        parameters.push(("sort", "trending".into()));
    }
    ("/search.json", parameters, None)
}

async fn annotate(
    state: &AppState,
    identity: &auth::Identity,
    page: &mut BookDiscoverPage,
    category: BookCategory,
) -> ApiResult<()> {
    let namespace = format!(
        "{}:{}",
        page.provider,
        if category == BookCategory::Manga {
            "manga"
        } else {
            "work"
        }
    );
    let ids: Vec<String> = page.items.iter().map(|item| item.id.clone()).collect();
    let requests: HashMap<String, (Uuid, String)> = sqlx::query_as::<_, (String, Uuid, String)>(
        "SELECT DISTINCT ON (external_id) external_id,id,status FROM requests WHERE provider=$1 AND external_id=ANY($2) AND NOT protected AND status NOT IN ('cancelled','rejected') ORDER BY external_id,created_at DESC",
    )
    .bind(&namespace)
    .bind(&ids)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|(id, request, status)| (id, (request, status)))
    .collect();
    let titles: Vec<String> = page
        .items
        .iter()
        .map(|item| item.title.to_lowercase())
        .collect();
    let owned: Vec<(String, Vec<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT lower(coalesce(CASE WHEN b.category IN ('comic','manga') THEN b.series END,b.title)),b.authors FROM book_entries b JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=b.library_id WHERE {} AND l.available AND lower(coalesce(CASE WHEN b.category IN ('comic','manga') THEN b.series END,b.title))=ANY($4) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id AND f.available)",
        crate::catalog::ACCESS
    )))
    .bind(identity.admin)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(&titles)
    .fetch_all(&state.db)
    .await?;
    for item in &mut page.items {
        let title = item.title.to_lowercase();
        item.in_library = owned.iter().any(|(owned, authors)| {
            *owned == title
                && (authors.is_empty()
                    || item.authors.is_empty()
                    || authors.iter().any(|author| {
                        item.authors
                            .iter()
                            .any(|wanted| wanted.eq_ignore_ascii_case(author))
                    }))
        });
        item.request = requests.get(&item.id).map(|(id, status)| DiscoverRequest {
            id: *id,
            status: status.clone(),
        });
    }
    Ok(())
}

#[utoipa::path(get, path = "/api/v1/books/discover", operation_id = "books_discover", tag = "books", params(BookDiscoverQuery), responses((status = 200, body = BookDiscoverPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn discover(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<BookDiscoverQuery>,
) -> ApiResult<Json<BookDiscoverPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let query = input.query.trim();
    let page = input.page.unwrap_or(1);
    if query.chars().count() > 200
        || query.chars().any(char::is_control)
        || !(1..=100).contains(&page)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_discover_query"));
    }
    let provider = if input.category == BookCategory::Manga {
        "anilist"
    } else {
        "openlibrary"
    };
    let integration: Integration = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE enabled AND kind=$1 ORDER BY name,id LIMIT 1")
        .bind(provider)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "book_provider_required"))?;
    let value = fetch(&state, &integration, lookup(input.category, query, page)).await?;
    let (items, more) = if provider == "anilist" {
        (
            anilist(&value),
            value["data"]["Page"]["pageInfo"]["hasNextPage"] == true,
        )
    } else {
        let items = open_library(&value);
        let total = value["numFound"].as_u64().unwrap_or(0);
        let more = if value["works"].is_array() {
            items.len() as u32 == PAGE_SIZE
        } else {
            u64::from(page * PAGE_SIZE) < total
        };
        (items, more)
    };
    let mut result = BookDiscoverPage {
        integration_id: integration.id,
        provider: provider.into(),
        items,
        page,
        next_page: (more && page < 100).then_some(page + 1),
    };
    annotate(&state, &identity, &mut result, input.category).await?;
    Ok(Json(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_feeds_become_requestable_titles() {
        let works = open_library(
            &json!({"works":[{"key":"/works/OL17930368W","title":"Atomic Habits","author_name":["James Clear"],"cover_i":12539702,"first_publish_year":2016},{"key":"/books/OL1M","title":"Edition"}]}),
        );
        assert_eq!(works.len(), 1);
        assert_eq!(works[0].poster.as_deref(), Some("openlibrary-12539702.jpg"));
        assert_eq!(works[0].authors, ["James Clear"]);
        let manga = anilist(
            &json!({"data":{"Page":{"pageInfo":{"hasNextPage":true},"media":[{"id":30664,"type":"MANGA","isAdult":false,"title":{"english":"Akira"},"startDate":{"year":1982},"coverImage":{"extraLarge":"https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30664-abc.jpg"},"staff":{"edges":[{"role":"Story & Art","node":{"name":{"full":"Katsuhiro Otomo"}}}]}},{"id":2,"type":"MANGA","isAdult":true,"title":{"english":"Hidden"}}]}}}),
        );
        assert_eq!(manga.len(), 1);
        assert_eq!(manga[0].poster.as_deref(), Some("anilist-bx30664-abc.jpg"));
        let (path, parameters, _) = lookup(BookCategory::Children, "", 2);
        assert_eq!(path, "/search.json");
        assert!(parameters.contains(&("sort", "trending".into())));
        assert!(parameters.contains(&("q", "subject_key:juvenile_fiction".into())));
        assert_eq!(lookup(BookCategory::Book, "", 1).0, "/trending/weekly.json");
        assert!(
            lookup(BookCategory::Manga, "akira", 1).2.unwrap()["query"]
                .as_str()
                .unwrap()
                .contains("SEARCH_MATCH")
        );
    }
}
