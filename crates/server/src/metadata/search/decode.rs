use super::models::{ProviderSearchInput, SearchHit, SearchPage};
use crate::metadata::providers::Reference;
use anyhow::{Result, ensure};
use serde_json::Value;
use std::collections::HashSet;

fn text(value: &Value, limit: usize) -> Result<Option<String>> {
    if value.is_null() {
        return Ok(None);
    }
    let text = value
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Invalid provider text"))?;
    ensure!(
        text.len() <= limit && !text.chars().any(char::is_control),
        "Invalid provider text"
    );
    Ok((!text.trim().is_empty()).then(|| text.trim().to_owned()))
}

fn year(value: &Value) -> Result<Option<u16>> {
    let Some(date) = text(value, 10)? else {
        return Ok(None);
    };
    let year = date.split('-').next().unwrap().parse::<u16>()?;
    ensure!((1..=9999).contains(&year), "Invalid provider year");
    Ok(Some(year))
}

pub(super) fn entity(provider: &str, input: &ProviderSearchInput) -> Result<String> {
    let entity = match (provider, input.kind.as_str()) {
        ("tmdb", "movie") => "movie",
        ("tmdb", "series" | "anime") => "tv",
        ("musicbrainz", "music") => input.entity.as_deref().unwrap_or("release-group"),
        ("anilist", "anime") => "media",
        ("anilist", "manga" | "comic") => "manga",
        ("openlibrary", "book" | "children" | "comic" | "manga") => "work",
        _ => anyhow::bail!("Provider kind mismatch"),
    };
    ensure!(
        input.entity.as_ref().is_none_or(|v| v == entity)
            && (provider != "musicbrainz" || matches!(entity, "release-group" | "release")),
        "Invalid search entity"
    );
    crate::metadata::providers::validate_locale(&input.locale)?;
    ensure!(
        !input.query.trim().is_empty()
            && input.query.len() <= 200
            && !input.query.chars().any(char::is_control)
            && (1..=500).contains(&input.page),
        "Invalid search query"
    );
    Ok(entity.into())
}

pub(super) fn page(
    provider: &str,
    input: &ProviderSearchInput,
    value: Value,
) -> Result<SearchPage> {
    let entity = entity(provider, input)?;
    let (values, more) = match provider {
        "tmdb" => {
            ensure!(
                value["page"].as_u64() == Some(input.page as u64),
                "Unexpected search page"
            );
            let total = value["total_pages"]
                .as_u64()
                .ok_or_else(|| anyhow::anyhow!("Invalid page count"))?;
            (&value["results"], (input.page as u64) < total)
        }
        "musicbrainz" => {
            let offset = (input.page as u64 - 1) * 25;
            ensure!(
                value["offset"].as_u64() == Some(offset),
                "Unexpected result offset"
            );
            let count = value["count"]
                .as_u64()
                .ok_or_else(|| anyhow::anyhow!("Invalid result count"))?;
            (
                &value[if entity == "release" {
                    "releases"
                } else {
                    "release-groups"
                }],
                offset + 25 < count,
            )
        }
        "anilist" => {
            ensure!(value.get("errors").is_none(), "Provider GraphQL errors");
            let page = &value["data"]["Page"];
            ensure!(
                page["pageInfo"]["currentPage"].as_u64() == Some(input.page as u64),
                "Unexpected search page"
            );
            (
                &page["media"],
                page["pageInfo"]["hasNextPage"]
                    .as_bool()
                    .ok_or_else(|| anyhow::anyhow!("Missing pagination state"))?,
            )
        }
        "openlibrary" => {
            let total = value["numFound"]
                .as_u64()
                .ok_or_else(|| anyhow::anyhow!("Invalid result count"))?;
            (&value["docs"], u64::from(input.page) * 25 < total)
        }
        _ => anyhow::bail!("Unsupported search provider"),
    };
    let values = values
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Invalid search results"))?;
    ensure!(values.len() <= 25, "Too many search results");
    let mut items = Vec::new();
    let mut identities = HashSet::new();
    for value in values {
        ensure!(value.is_object(), "Invalid result");
        let anilist_type = if entity == "manga" { "MANGA" } else { "ANIME" };
        if provider == "tmdb" && value["adult"] != false
            || provider == "anilist" && (value["isAdult"] != false || value["type"] != anilist_type)
        {
            continue;
        }
        let id = if provider == "musicbrainz" {
            text(&value["id"], 36)?.ok_or_else(|| anyhow::anyhow!("Missing identity"))?
        } else if provider == "openlibrary" {
            let Some(id) = value["key"]
                .as_str()
                .and_then(|key| key.strip_prefix("/works/"))
            else {
                continue;
            };
            id.to_owned()
        } else {
            value["id"]
                .as_u64()
                .ok_or_else(|| anyhow::anyhow!("Missing identity"))?
                .to_string()
        };
        let reference = Reference {
            entity: entity.clone(),
            id,
            locale: input.locale.clone(),
        };
        reference.validate(provider)?;
        ensure!(
            identities.insert(reference.id.clone()),
            "Duplicate result identity"
        );
        let title = match provider {
            "tmdb" => text(&value[if entity == "tv" { "name" } else { "title" }], 300)?,
            "musicbrainz" | "openlibrary" => text(&value["title"], 300)?,
            "anilist" => ["english", "romaji", "native"]
                .into_iter()
                .map(|key| text(&value["title"][key], 300))
                .collect::<Result<Vec<_>>>()?
                .into_iter()
                .flatten()
                .next(),
            _ => unreachable!(),
        }
        .ok_or_else(|| anyhow::anyhow!("Missing title"))?;
        let original_title = match provider {
            "tmdb" => text(
                &value[if entity == "tv" {
                    "original_name"
                } else {
                    "original_title"
                }],
                300,
            )?,
            "anilist" => text(&value["title"]["native"], 300)?,
            _ => None,
        };
        let year = match provider {
            "tmdb" => year(
                &value[if entity == "tv" {
                    "first_air_date"
                } else {
                    "release_date"
                }],
            )?,
            "musicbrainz" => year(
                &value[if entity == "release" {
                    "date"
                } else {
                    "first-release-date"
                }],
            )?,
            "openlibrary" => value["first_publish_year"]
                .as_u64()
                .map(|year| {
                    ensure!((1..=9999).contains(&year), "Invalid provider year");
                    Ok(year as u16)
                })
                .transpose()?,
            "anilist" => (if entity == "manga" {
                &value["startDate"]["year"]
            } else {
                &value["seasonYear"]
            })
            .as_u64()
            .map(|year| {
                ensure!((1..=9999).contains(&year), "Invalid provider year");
                Ok(year as u16)
            })
            .transpose()?,
            _ => None,
        };
        let artist = if provider == "musicbrainz" {
            let credits = value["artist-credit"]
                .as_array()
                .ok_or_else(|| anyhow::anyhow!("Missing artist credits"))?;
            ensure!(credits.len() <= 100, "Too many credits");
            let mut name = String::new();
            for credit in credits {
                name.push_str(
                    &text(&credit["name"], 300)?
                        .ok_or_else(|| anyhow::anyhow!("Missing credit"))?,
                );
                text(&credit["joinphrase"], 30)?;
                if let Some(join) = credit["joinphrase"].as_str() {
                    name.push_str(join);
                }
            }
            ensure!(
                name.len() <= 300 && !name.is_empty(),
                "Invalid artist credit"
            );
            Some(name)
        } else {
            None
        };
        let author = match provider {
            "openlibrary" => value["author_name"]
                .as_array()
                .and_then(|names| names.first())
                .map(|name| text(name, 300))
                .transpose()?
                .flatten(),
            "anilist" if entity == "manga" => value["staff"]["edges"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|edge| {
                    edge["role"]
                        .as_str()
                        .is_some_and(|role| role.to_ascii_lowercase().starts_with("story"))
                })
                .map(|edge| text(&edge["node"]["name"]["full"], 300))
                .transpose()?
                .flatten(),
            _ => None,
        };
        items.push(SearchHit {
            provider: provider.into(),
            reference,
            kind: input.kind.clone(),
            title,
            original_title,
            year,
            artist,
            author,
            disambiguation: if provider == "musicbrainz" {
                text(&value["disambiguation"], 1000)?
            } else {
                None
            },
        });
    }
    Ok(SearchPage {
        page: input.page,
        next_page: (more && input.page < 500).then_some(input.page + 1),
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use uuid::Uuid;
    fn input(kind: &str) -> ProviderSearchInput {
        ProviderSearchInput {
            integration_id: Uuid::new_v4(),
            query: "Title".into(),
            kind: kind.into(),
            locale: "en".into(),
            page: 1,
            entity: None,
        }
    }

    #[test]
    fn parses_paged_identities_and_omits_restricted_results_and_links() {
        let movie = page("tmdb", &input("movie"), json!({"page":1,"total_pages":2,"results":[{"id":42,"adult":false,"title":"Film","original_title":"Original","release_date":"2026-01-01","poster_path":"private-link"},{"id":43,"adult":true,"title":"Restricted"},{"id":44,"title":"Unknown restriction"}]})).unwrap();
        assert_eq!(movie.items.len(), 1);
        assert_eq!(movie.items[0].reference.entity, "movie");
        assert_eq!(movie.items[0].year, Some(2026));
        assert_eq!(movie.next_page, Some(2));
        assert!(
            !serde_json::to_string(&movie)
                .unwrap()
                .contains("private-link")
        );
        let anime = page("anilist", &input("anime"), json!({"data":{"Page":{"pageInfo":{"currentPage":1,"hasNextPage":false},"media":[{"id":2,"type":"ANIME","isAdult":false,"title":{"native":"作品","romaji":"Title"},"seasonYear":2025},{"id":3,"type":"MANGA","isAdult":false}]}}})).unwrap();
        assert_eq!(anime.items.len(), 1);
        assert_eq!(anime.items[0].original_title.as_deref(), Some("作品"));
        assert!(
            page(
                "tmdb",
                &input("movie"),
                json!({"page":2,"total_pages":2,"results":[]})
            )
            .is_err()
        );
    }

    #[test]
    fn album_editions_have_distinct_namespaces_and_credit_names() {
        let id = "00000000-0000-4000-8000-000000000002";
        let value = json!({"id":id,"title":"Album","artist-credit":[{"name":"AC/DC","joinphrase":""}],"first-release-date":"2025","date":"2026-01"});
        let group = page(
            "musicbrainz",
            &input("music"),
            json!({"count":26,"offset":0,"release-groups":[value]}),
        )
        .unwrap();
        assert_eq!(group.items[0].artist.as_deref(), Some("AC/DC"));
        assert_eq!(group.items[0].reference.entity, "release-group");
        let mut edition_input = input("music");
        edition_input.entity = Some("release".into());
        let edition = page(
            "musicbrainz",
            &edition_input,
            json!({"count":1,"offset":0,"releases":[value]}),
        )
        .unwrap();
        assert_eq!(edition.items[0].reference.entity, "release");
        assert_eq!(edition.items[0].year, Some(2026));
        assert!(
            entity(
                "musicbrainz",
                &ProviderSearchInput {
                    entity: Some("artist".into()),
                    ..input("music")
                }
            )
            .is_err()
        );
    }
}
