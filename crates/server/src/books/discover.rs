mod anilist;
mod open_library;

use super::models::BookCategory;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::{
        discover::{
            DetailsQuery, DiscoverDetails, DiscoverGenre, DiscoverPage, DiscoverQuery,
            DiscoverRequest, bad_request, patch_details,
        },
        providers::Reference,
        transport,
    },
};
use axum::http::StatusCode;
use chrono::Utc;
use std::collections::{BTreeSet, HashMap};
use uuid::Uuid;

const PAGE_SIZE: u32 = 24;
const LAST_PAGE: u32 = 100;
const CACHE_SECONDS: f64 = 3600.0;

fn provider(category: BookCategory) -> &'static str {
    if category == BookCategory::Manga {
        "anilist"
    } else {
        "openlibrary"
    }
}

async fn integration(state: &AppState, provider: &str) -> ApiResult<Integration> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE enabled AND kind=$1 ORDER BY name,id LIMIT 1")
        .bind(provider)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "book_provider_required"))
}

async fn annotate(
    state: &AppState,
    identity: &auth::Identity,
    page: &mut DiscoverPage,
    category: BookCategory,
) -> ApiResult<()> {
    let namespace = format!(
        "{}:{}",
        provider(category),
        if category == BookCategory::Manga {
            "manga"
        } else {
            "work"
        }
    );
    let ids: Vec<String> = page.items.iter().map(|item| item.id.clone()).collect();
    let requests: HashMap<String, DiscoverRequest> =
        sqlx::query_as::<_, (String, Uuid, String, Vec<String>)>(
            "SELECT DISTINCT ON (external_id) external_id,id,status,languages FROM requests WHERE provider=$1 AND external_id=ANY($2) AND NOT protected AND status NOT IN ('cancelled','rejected') ORDER BY external_id,created_at DESC",
        )
        .bind(&namespace)
        .bind(&ids)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .map(|(external, id, status, languages)| {
            (
                external,
                DiscoverRequest {
                    id,
                    status,
                    languages,
                },
            )
        })
        .collect();
    let titles: Vec<String> = page
        .items
        .iter()
        .map(|item| item.title.to_lowercase())
        .collect();
    let owned: Vec<(String, Vec<String>, Vec<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT lower(coalesce(CASE WHEN b.category IN ('comic','manga') THEN b.series END,b.title)),b.authors,b.languages FROM book_entries b JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=b.library_id WHERE {} AND l.available AND lower(coalesce(CASE WHEN b.category IN ('comic','manga') THEN b.series END,b.title))=ANY($4) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id AND f.available)",
        crate::catalog::ACCESS
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(&titles)
    .fetch_all(&state.db)
    .await?;
    for item in &mut page.items {
        let title = item.title.to_lowercase();
        let mut languages = BTreeSet::new();
        for (_, _, owned_languages) in owned.iter().filter(|(owned, authors, _)| {
            *owned == title
                && (authors.is_empty()
                    || item.creators.is_empty()
                    || authors.iter().any(|author| {
                        item.creators
                            .iter()
                            .any(|wanted| wanted.eq_ignore_ascii_case(author))
                    }))
        }) {
            item.in_library = true;
            languages.extend(owned_languages.iter().cloned());
        }
        item.library_languages = languages.into_iter().collect();
        item.request = requests.get(&item.id).cloned();
    }
    Ok(())
}

pub(crate) async fn browse(
    state: &AppState,
    identity: &auth::Identity,
    input: &DiscoverQuery,
) -> ApiResult<DiscoverPage> {
    let category = input.category.unwrap_or(BookCategory::Book);
    let number = input.page();
    if number > LAST_PAGE {
        return Err(bad_request("invalid_discover_query"));
    }
    let today = Utc::now().date_naive();
    let feed = if category == BookCategory::Manga {
        anilist::lookup(input, today)
    } else {
        open_library::lookup(input, category, today)
    }
    .map_err(bad_request)?;
    let integration = integration(state, provider(category)).await?;
    let value = transport::feed(state, &integration, feed, CACHE_SECONDS).await?;
    let (items, total_pages) = if category == BookCategory::Manga {
        anilist::decode(&value, number)
    } else {
        open_library::decode(&value, category, number)
    };
    let mut page = DiscoverPage {
        integration_id: integration.id,
        items,
        page: number,
        total_pages: total_pages.min(LAST_PAGE),
    };
    annotate(state, identity, &mut page, category).await?;
    Ok(page)
}

pub(crate) async fn details(state: &AppState, input: &DetailsQuery) -> ApiResult<DiscoverDetails> {
    let category = input.category.unwrap_or(BookCategory::Book);
    let integration = integration(state, provider(category)).await?;
    let reference = Reference {
        entity: if category == BookCategory::Manga {
            "manga"
        } else {
            "work"
        }
        .into(),
        id: input.id.clone(),
        locale: "en".into(),
    };
    let patch = transport::fetch_queued(state, &integration, &reference).await?;
    Ok(patch_details(&patch.fields))
}

pub(crate) fn genres(category: BookCategory) -> Vec<DiscoverGenre> {
    if category == BookCategory::Manga {
        anilist::GENRES
            .iter()
            .map(|name| DiscoverGenre {
                id: (*name).into(),
                name: (*name).into(),
            })
            .collect()
    } else {
        open_library::SUBJECTS
            .iter()
            .map(|(id, name)| DiscoverGenre {
                id: (*id).into(),
                name: (*name).into(),
            })
            .collect()
    }
}
