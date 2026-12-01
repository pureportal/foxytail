use super::{
    prepare::{Found, NAME_QUERIES, fetch},
    snapshot::Snapshot,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{
        Integration,
        indexer::{
            models::{Category, IndexerCapabilities},
            release_name::normalized_title,
        },
    },
};
use axum::http::StatusCode;
use std::collections::HashSet;

const QUERIES: usize = 4;

pub(super) fn applies(snapshot: &Snapshot) -> bool {
    snapshot.protected && matches!(snapshot.kind.as_str(), "anime" | "movie")
}

fn adult(category: &Category) -> bool {
    category.id / 1000 == 6
}

fn animation(category: &Category) -> bool {
    category.id / 1000 == 5
        && category.parent_id.is_some()
        && (category.id == 5070 || category.name.to_lowercase().contains("anime"))
}

struct Categories {
    allowed: Vec<u32>,
    filter: String,
}

fn categories(caps: &IndexerCapabilities, anime: bool) -> Categories {
    let wanted = |category: &&Category| adult(category) || (anime && animation(category));
    Categories {
        allowed: caps
            .categories
            .iter()
            .filter(wanted)
            .map(|category| category.id)
            .collect(),
        filter: caps
            .categories
            .iter()
            .filter(wanted)
            .filter(|category| !adult(category) || category.parent_id.is_none())
            .map(|category| category.id.to_string())
            .collect::<Vec<_>>()
            .join(","),
    }
}

fn queries(snapshot: &Snapshot) -> Vec<String> {
    let alternatives = snapshot.source.iter().flat_map(|source| {
        source.fields["original_title"]
            .as_str()
            .into_iter()
            .chain(source.aliases.iter().map(String::as_str))
            .filter(|name| name.is_ascii())
    });
    let mut seen = HashSet::new();
    let mut queries: Vec<String> = std::iter::once(snapshot.title.as_str())
        .chain(alternatives)
        .filter(|name| name.len() <= 200 && seen.insert(normalized_title(name)))
        .take(QUERIES)
        .map(str::to_owned)
        .collect();
    queries.extend(
        snapshot
            .names
            .iter()
            .filter(|name| name.len() <= 200 && seen.insert(normalized_title(name)))
            .take(NAME_QUERIES)
            .cloned(),
    );
    queries
}

pub(super) async fn search(
    state: &AppState,
    integration: &Integration,
    caps: &IndexerCapabilities,
    snapshot: &Snapshot,
    page_size: u32,
    custom: Option<&str>,
) -> ApiResult<Found> {
    if !caps.searches.iter().any(|cap| {
        cap.available && cap.function == "search" && cap.parameters.iter().any(|p| p == "q")
    }) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "indexer_search_unsupported",
        ));
    }
    let categories = categories(caps, snapshot.kind == "anime");
    if categories.filter.is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "indexer_category_unsupported",
        ));
    }
    let mut guids = HashSet::new();
    let mut releases = Vec::new();
    let queries = custom.map_or_else(|| queries(snapshot), |query| vec![query.to_owned()]);
    for query in &queries {
        let parameters = [
            ("t", "search".to_owned()),
            ("q", query.clone()),
            ("cat", categories.filter.clone()),
            ("o", "xml".into()),
            ("extended", "1".into()),
            ("limit", page_size.to_string()),
            ("offset", "0".into()),
        ];
        let found = fetch(state, integration, &parameters, 0, page_size).await?;
        releases.extend(
            found
                .releases
                .into_iter()
                .filter(|(guid, _)| guids.insert(guid.clone())),
        );
    }
    Ok(Found {
        total: releases.len() as u64,
        releases,
        allowed_categories: categories.allowed,
        next_offset: None,
        queries,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        integrations::indexer::models::SearchCapability,
        metadata::providers::{Patch, Reference},
        requests::scope::RequestScope,
    };
    use serde_json::json;
    use uuid::Uuid;

    fn category(id: u32, name: &str, parent_id: Option<u32>) -> Category {
        Category {
            id,
            name: name.into(),
            parent_id,
        }
    }

    fn capabilities() -> IndexerCapabilities {
        IndexerCapabilities {
            max_limit: 100,
            searches: vec![SearchCapability {
                function: "search".into(),
                available: true,
                parameters: vec!["q".into()],
            }],
            categories: vec![
                category(2000, "Movies", None),
                category(2040, "HD", Some(2000)),
                category(5000, "TV", None),
                category(5040, "HD", Some(5000)),
                category(5070, "Anime", Some(5000)),
                category(5100, "TV - DE", None),
                category(5170, "Anime", Some(5100)),
                category(6000, "XXX", None),
                category(6030, "XviD", Some(6000)),
                category(6040, "x264", Some(6000)),
            ],
        }
    }

    fn snapshot(kind: &str, title: &str, original: &str, aliases: &[&str]) -> Snapshot {
        Snapshot {
            title: title.into(),
            kind: kind.into(),
            protected: true,
            owner: Uuid::nil(),
            scope: RequestScope::Title,
            source: Some(Patch {
                provider: "tmdb".into(),
                reference: Reference {
                    entity: "tv".into(),
                    id: "89827".into(),
                    locale: "en".into(),
                },
                fields: json!({"title": title, "original_title": original}),
                external_ids: json!({}),
                aliases: aliases.iter().map(|alias| (*alias).to_owned()).collect(),
                fetched_at: chrono::Utc::now(),
                attribution: String::new(),
            }),
            names: Vec::new(),
        }
    }

    #[test]
    fn anime_searches_every_anime_category_and_adult_parent() {
        let found = categories(&capabilities(), true);
        assert_eq!(found.filter, "5070,5170,6000");
        assert_eq!(found.allowed, vec![5070, 5170, 6000, 6030, 6040]);
    }

    #[test]
    fn movies_search_adult_categories_only() {
        let found = categories(&capabilities(), false);
        assert_eq!(found.filter, "6000");
        assert_eq!(found.allowed, vec![6000, 6030, 6040]);
    }

    #[test]
    fn queries_add_romanized_titles_once() {
        let request = snapshot(
            "anime",
            "Heart-Pounding Little Landlady",
            "dokidokiりとる大家さん",
            &[
                "Heart-Pounding Little Landlady",
                "Dokidoki Little Ooyasan",
                "두근두근 리틀 집주인",
                "Heart-Throbbing Little Landlady",
                "Dokidoki Little Ooya-san",
                "Doki Doki Little Ooyasan",
            ],
        );
        assert_eq!(
            queries(&request),
            [
                "Heart-Pounding Little Landlady",
                "Dokidoki Little Ooyasan",
                "Heart-Throbbing Little Landlady",
                "Dokidoki Little Ooya-san",
            ]
        );
    }

    #[test]
    fn queries_include_names_found_by_the_assistant() {
        let mut request = snapshot(
            "movie",
            "A Dirty Cinderella Story",
            "A Dirty Cinderella Story",
            &[],
        );
        request.names = vec![
            "Dirty Cinderella Story".into(),
            "a dirty cinderella story".into(),
            "Cinderella XXX".into(),
            "Dirty Cinderella".into(),
            "Cinderella Parody".into(),
        ];
        assert_eq!(
            queries(&request),
            [
                "A Dirty Cinderella Story",
                "Dirty Cinderella Story",
                "Cinderella XXX",
                "Dirty Cinderella",
            ]
        );
    }

    #[test]
    fn queries_skip_non_latin_titles() {
        let request = snapshot(
            "anime",
            "Oni Chichi",
            "鬼父",
            &[
                "Oni Chichi",
                "鬼父",
                "Похотливый папаша",
                "Demon Father",
                "Oni-Chichi",
            ],
        );
        assert_eq!(queries(&request), ["Oni Chichi", "Demon Father"]);
    }

    #[test]
    fn only_protected_anime_and_movies_use_private_search() {
        let mut request = snapshot("anime", "Oni Chichi", "鬼父", &[]);
        assert!(applies(&request));
        request.kind = "music".into();
        assert!(!applies(&request));
        request.kind = "movie".into();
        request.protected = false;
        assert!(!applies(&request));
    }
}
