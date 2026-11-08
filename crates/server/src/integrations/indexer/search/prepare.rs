use super::{Prepared, snapshot};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{
        Integration,
        indexer::{models::ReleasePolicy, transport, xml},
    },
    metadata,
};
use axum::http::StatusCode;
use uuid::Uuid;

pub(crate) async fn prepare(
    state: &AppState,
    integration: &Integration,
    id: Uuid,
    policy: ReleasePolicy,
    season_focus: Option<u32>,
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
    let title = &snapshot.title;
    let kind = &snapshot.kind;
    let scope = &snapshot.scope;
    let source = &snapshot.source;
    if title.len() > 200 {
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
        crate::requests::scope::RequestScope::Season { season }
        | crate::requests::scope::RequestScope::Episode { season, .. } => {
            if !capability.parameters.iter().any(|p| p == "season") {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "indexer_scope_unsupported",
                ));
            }
            parameters.push(("season", season.to_string()));
            if let crate::requests::scope::RequestScope::Episode { episode, .. } = &scope {
                if !capability.parameters.iter().any(|p| p == "ep") {
                    return Err(ApiError(
                        StatusCode::BAD_REQUEST,
                        "indexer_scope_unsupported",
                    ));
                }
                parameters.push(("ep", episode.to_string()));
            }
        }
        crate::requests::scope::RequestScope::Title => {
            if let Some(season) = season_focus.filter(|_| {
                matches!(kind.as_str(), "series" | "anime")
                    && capability.parameters.iter().any(|p| p == "season")
            }) {
                parameters.push(("season", season.to_string()));
            }
        }
        _ => {}
    }
    let document = transport::request(state, integration, &parameters, 4 * 1024 * 1024).await?;
    let (total, releases) = match xml::releases(&document, offset, page_size) {
        Ok(releases) => releases,
        Err(_) => {
            metadata::transport::failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_indexer_response",
            ));
        }
    };
    metadata::transport::success(state, integration).await?;
    let end = offset.checked_add(releases.len() as u32).ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_indexer_response",
    ))?;
    if releases.is_empty() && u64::from(offset) < total {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "indexer_pagination_stalled",
        ));
    }
    let next_offset = (u64::from(end) < total).then_some(end);
    Ok(Prepared {
        request_id: id,
        indexer_id: integration.id,
        configuration_signature: integration.configuration_signature(),
        snapshot,
        policy,
        total,
        releases,
        allowed_categories,
        page_size,
        offset,
        next_offset,
        search_id,
        season_focus,
    })
}
