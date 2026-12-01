use super::{Prepared, protected, snapshot, snapshot::Snapshot};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{
        Integration,
        indexer::{
            models::{IndexedRelease, IndexerCapabilities, ReleasePolicy},
            transport, xml,
        },
    },
    metadata,
    requests::scope::RequestScope,
};
use axum::http::StatusCode;
use std::collections::HashSet;
use uuid::Uuid;

pub(super) const NAME_QUERIES: usize = 3;

pub(crate) async fn prepare(
    state: &AppState,
    integration: &Integration,
    id: Uuid,
    policy: ReleasePolicy,
    season_focus: Option<u32>,
    query: Option<String>,
) -> ApiResult<Prepared> {
    fetch_page(
        state,
        integration,
        Page {
            id,
            policy,
            offset: 0,
            page_size: None,
            search_id: None,
            season_focus,
            query,
        },
    )
    .await
}

pub(super) struct Page {
    pub id: Uuid,
    pub policy: ReleasePolicy,
    pub offset: u32,
    pub page_size: Option<u32>,
    pub search_id: Option<Uuid>,
    pub season_focus: Option<u32>,
    pub query: Option<String>,
}

pub(super) struct Found {
    pub total: u64,
    pub releases: Vec<(String, IndexedRelease)>,
    pub allowed_categories: Vec<u32>,
    pub next_offset: Option<u32>,
    pub queries: Vec<String>,
}

pub(super) async fn fetch_page(
    state: &AppState,
    integration: &Integration,
    page: Page,
) -> ApiResult<Prepared> {
    let Page {
        id,
        policy,
        offset,
        page_size,
        search_id,
        season_focus,
        query,
    } = page;
    policy
        .validate()
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_release_policy"))?;
    if crate::requests::coverage::refresh(state, id).await? {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    let mut connection = state.db.acquire().await?;
    let snapshot = snapshot::read(&mut connection, id).await?;
    drop(connection);
    if snapshot.title.len() > 200 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_query"));
    }
    let caps = transport::capabilities(state, integration, false).await?;
    let page_size = page_size.unwrap_or(caps.max_limit.min(100));
    if page_size > caps.max_limit {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "indexer_capabilities_changed",
        ));
    }
    let found = if protected::applies(&snapshot) {
        protected::search(
            state,
            integration,
            &caps,
            &snapshot,
            page_size,
            query.as_deref(),
        )
        .await?
    } else {
        let listing = Listing {
            caps: &caps,
            snapshot: &snapshot,
            offset,
            page_size,
            season_focus,
            query: query.as_deref(),
        };
        standard(state, integration, listing).await?
    };
    Ok(Prepared {
        request_id: id,
        indexer_id: integration.id,
        configuration_signature: integration.configuration_signature(),
        snapshot,
        policy,
        total: found.total,
        releases: found.releases,
        allowed_categories: found.allowed_categories,
        page_size,
        offset,
        next_offset: found.next_offset,
        search_id,
        season_focus,
        queries: found.queries,
        custom_query: query,
    })
}

pub(super) async fn fetch(
    state: &AppState,
    integration: &Integration,
    parameters: &[(&str, String)],
    offset: u32,
    page_size: u32,
) -> ApiResult<xml::Page> {
    let document = transport::request(state, integration, parameters, 4 * 1024 * 1024).await?;
    match xml::releases(&document, offset, page_size) {
        Ok(page) => {
            metadata::transport::success(state, integration).await?;
            Ok(page)
        }
        Err(error) => {
            tracing::warn!(error_code = "invalid_indexer_response", indexer_id = %integration.id, cause = %error, "Indexer results unreadable");
            metadata::transport::failure(state, integration, None).await?;
            Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_indexer_response",
            ))
        }
    }
}

struct Listing<'a> {
    caps: &'a IndexerCapabilities,
    snapshot: &'a Snapshot,
    offset: u32,
    page_size: u32,
    season_focus: Option<u32>,
    query: Option<&'a str>,
}

async fn standard(
    state: &AppState,
    integration: &Integration,
    listing: Listing<'_>,
) -> ApiResult<Found> {
    let Listing {
        caps,
        snapshot,
        offset,
        page_size,
        season_focus,
        query,
    } = listing;
    let Snapshot {
        title,
        kind,
        scope,
        source,
        ..
    } = snapshot;
    let book_search = caps.searches.iter().any(|cap| {
        cap.available && cap.function == "book" && cap.parameters.iter().any(|p| p == "title")
    });
    let (function, parameter, category) = match kind.as_str() {
        "movie" => ("movie", "q", 2000),
        "series" | "anime" => ("tvsearch", "q", 5000),
        "music" => ("music", "album", 3000),
        kind if crate::books::is_book_kind(kind) && book_search => ("book", "title", 7000),
        kind if crate::books::is_book_kind(kind) => ("search", "q", 7000),
        _ => {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "unsupported_request_kind",
            ));
        }
    };
    if !caps
        .categories
        .iter()
        .any(|c| c.id == category && c.parent_id.is_none())
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "indexer_category_unsupported",
        ));
    }
    let parents: Vec<u32> = caps
        .categories
        .iter()
        .filter(|c| {
            c.parent_id.is_none()
                && (c.id == category || (category != 3000 && c.id / 1000 == category / 1000))
        })
        .map(|c| c.id)
        .collect();
    let allowed_categories: Vec<_> = caps
        .categories
        .iter()
        .filter(|c| {
            parents.contains(&c.id) || c.parent_id.is_some_and(|parent| parents.contains(&parent))
        })
        .map(|c| c.id)
        .collect();
    let category_filter = parents
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    if let Some(query) = query {
        return custom(
            state,
            integration,
            caps,
            Custom {
                query,
                category_filter,
                allowed_categories,
                offset,
                page_size,
            },
        )
        .await;
    }
    if !caps.searches.iter().any(|cap| {
        cap.available
            && cap.function == function
            && cap.parameters.iter().any(|p| {
                p == parameter
                    || (p == "imdbid"
                        && source.as_ref().is_some_and(|source| {
                            source.external_ids[format!("imdb:{}", source.reference.entity)]["id"]
                                .is_string()
                        }))
            })
    }) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "indexer_search_unsupported",
        ));
    }
    let capability = caps
        .searches
        .iter()
        .find(|cap| cap.available && cap.function == function)
        .unwrap();
    let mut parameters = vec![
        ("t", function.to_owned()),
        (parameter, title.clone()),
        ("cat", category_filter),
        ("o", "xml".into()),
        ("extended", "1".into()),
        ("limit", page_size.to_string()),
        ("offset", offset.to_string()),
    ];
    if let Some(source) = source {
        if let Some(imdb) = source.external_ids[format!("imdb:{}", source.reference.entity)]["id"]
            .as_str()
            .filter(|_| capability.parameters.iter().any(|p| p == "imdbid"))
        {
            parameters.retain(|(key, _)| *key != parameter);
            parameters.push(("imdbid", imdb.trim_start_matches("tt").to_owned()));
        }
        if kind == "music"
            && capability.parameters.iter().any(|p| p == "artist")
            && let Some(artist) = source.fields["artist"].as_str()
        {
            parameters.push(("artist", artist.to_owned()));
        }
        if function == "book"
            && capability.parameters.iter().any(|p| p == "author")
            && let Some(author) = source.fields["author"].as_str()
        {
            parameters.push(("author", author.to_owned()));
        }
    }
    match scope {
        RequestScope::Season { season } | RequestScope::Episode { season, .. } => {
            if !capability.parameters.iter().any(|p| p == "season") {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "indexer_scope_unsupported",
                ));
            }
            parameters.push(("season", season.to_string()));
            if let RequestScope::Episode { episode, .. } = scope {
                if !capability.parameters.iter().any(|p| p == "ep") {
                    return Err(ApiError(
                        StatusCode::BAD_REQUEST,
                        "indexer_scope_unsupported",
                    ));
                }
                parameters.push(("ep", episode.to_string()));
            }
        }
        RequestScope::Title => {
            if let Some(season) = season_focus.filter(|_| {
                matches!(kind.as_str(), "series" | "anime")
                    && capability.parameters.iter().any(|p| p == "season")
            }) {
                parameters.push(("season", season.to_string()));
            }
        }
        _ => {}
    }
    let mut queries = vec![
        parameters
            .iter()
            .find(|(key, _)| *key == parameter || *key == "imdbid")
            .map(|(key, value)| {
                if *key == "imdbid" {
                    format!("tt{value}")
                } else {
                    value.clone()
                }
            })
            .unwrap_or_default(),
    ];
    let xml::Page {
        total,
        listed,
        mut releases,
    } = fetch(state, integration, &parameters, offset, page_size).await?;
    let end = offset.checked_add(listed).ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_indexer_response",
    ))?;
    if listed == 0 && u64::from(offset) < total {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "indexer_pagination_stalled",
        ));
    }
    if offset == 0 {
        let mut guids: HashSet<String> = releases.iter().map(|(guid, _)| guid.clone()).collect();
        let by_identifier = parameters.iter().any(|(key, _)| *key == "imdbid");
        let titled = (by_identifier && kind == "movie").then(|| {
            source
                .as_ref()
                .and_then(|source| source.fields["year"].as_u64())
                .map_or_else(|| title.clone(), |year| format!("{title} {year}"))
        });
        for name in titled
            .into_iter()
            .chain(snapshot.names.iter().take(NAME_QUERIES).cloned())
        {
            let mut named = parameters.clone();
            named.retain(|(key, _)| *key != parameter && *key != "imdbid" && *key != "offset");
            named.push((parameter, name.clone()));
            named.push(("offset", "0".into()));
            let found = fetch(state, integration, &named, 0, page_size).await?;
            releases.extend(
                found
                    .releases
                    .into_iter()
                    .filter(|(guid, _)| guids.insert(guid.clone())),
            );
            queries.push(name);
        }
    }
    Ok(Found {
        total,
        releases,
        allowed_categories,
        next_offset: (u64::from(end) < total).then_some(end),
        queries,
    })
}

struct Custom<'a> {
    query: &'a str,
    category_filter: String,
    allowed_categories: Vec<u32>,
    offset: u32,
    page_size: u32,
}

async fn custom(
    state: &AppState,
    integration: &Integration,
    caps: &IndexerCapabilities,
    search: Custom<'_>,
) -> ApiResult<Found> {
    if !caps.searches.iter().any(|cap| {
        cap.available && cap.function == "search" && cap.parameters.iter().any(|p| p == "q")
    }) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "indexer_search_unsupported",
        ));
    }
    let parameters = [
        ("t", "search".to_owned()),
        ("q", search.query.to_owned()),
        ("cat", search.category_filter),
        ("o", "xml".into()),
        ("extended", "1".into()),
        ("limit", search.page_size.to_string()),
        ("offset", search.offset.to_string()),
    ];
    let xml::Page {
        total,
        listed,
        releases,
    } = fetch(
        state,
        integration,
        &parameters,
        search.offset,
        search.page_size,
    )
    .await?;
    if listed == 0 && u64::from(search.offset) < total {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "indexer_pagination_stalled",
        ));
    }
    let end = search.offset.checked_add(listed).ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_indexer_response",
    ))?;
    Ok(Found {
        total,
        releases,
        allowed_categories: search.allowed_categories,
        next_offset: (u64::from(end) < total).then_some(end),
        queries: vec![search.query.to_owned()],
    })
}
