use super::{
    DiscoverItem, bad_request, library::annotate, titles::decode_item, titles::fetch_cached,
    tmdb_integration,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

const TITLE_LIMIT: usize = 60;
const TALK_GENRES: [u32; 2] = [10763, 10767];

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct PersonDetailsQuery {
    #[param(max_length = 200)]
    pub name: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverPerson {
    pub integration_id: Uuid,
    pub name: String,
    pub profile: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub biography: Option<String>,
    pub birthday: Option<String>,
    pub deathday: Option<String>,
    pub birthplace: Option<String>,
    pub titles: Vec<DiscoverItem>,
}

fn matching_person(value: &Value, name: &str) -> Option<u64> {
    value["results"]
        .as_array()?
        .iter()
        .filter(|person| person["adult"] != true)
        .find(|person| {
            person["name"]
                .as_str()
                .is_some_and(|found| found.to_lowercase() == name.to_lowercase())
        })?["id"]
        .as_u64()
}

fn plays_themselves(credit: &Value) -> bool {
    credit["character"]
        .as_str()
        .is_some_and(|role| role.starts_with("Self") || role.starts_with("Themselves"))
}

fn credits(value: &Value) -> Vec<DiscoverItem> {
    let mut credits: Vec<&Value> = ["cast", "crew"]
        .iter()
        .filter_map(|group| value["combined_credits"][group].as_array())
        .flatten()
        .filter(|credit| credit["adult"] != true && !plays_themselves(credit))
        .collect();
    credits.sort_by_key(|credit| std::cmp::Reverse(credit["vote_count"].as_u64().unwrap_or(0)));
    let mut seen = HashSet::new();
    credits
        .into_iter()
        .filter_map(|credit| {
            let kind = match credit["media_type"].as_str()? {
                "movie" => "movie",
                "tv" => "series",
                _ => return None,
            };
            decode_item(kind, credit)
        })
        .filter(|item| {
            !item.genres.iter().any(|genre| TALK_GENRES.contains(genre))
                && seen.insert((item.entity.clone(), item.id.clone()))
        })
        .take(TITLE_LIMIT)
        .collect()
}

#[utoipa::path(
    get,
    path = "/person-details",
    operation_id = "get_person_details",
    tag = "discover",
    summary = "Get a person's biography and best-known titles",
    description = "Looks up an actor, director or other person by name and returns their biography with their best-known movies and series, including titles that are not in the library. Each title says whether it is already in the library or requested.",
    params(PersonDetailsQuery),
    responses((status = 200, description = "OK", body = DiscoverPerson)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["filmography", "biography", "known for"], "openWorld": true})))
)]
pub async fn details(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<PersonDetailsQuery>,
) -> ApiResult<Json<DiscoverPerson>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let name = super::phrase(Some(&input.name))
        .map_err(bad_request)?
        .ok_or(bad_request("invalid_discover_query"))?;
    let integration = tmdb_integration(&state).await?;
    let language = ("language", "en-US".to_owned());
    let found = fetch_cached(
        &state,
        &integration,
        "/3/search/person",
        &[language.clone(), ("query", name.to_owned())],
    )
    .await?;
    let id = matching_person(&found, name).ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let person = fetch_cached(
        &state,
        &integration,
        &format!("/3/person/{id}"),
        &[
            language,
            ("append_to_response", "combined_credits".to_owned()),
        ],
    )
    .await?;
    let (mut movies, mut series): (Vec<_>, Vec<_>) = credits(&person)
        .into_iter()
        .enumerate()
        .partition(|(_, item)| item.entity == "movie");
    for (entity, group) in [("movie", &mut movies), ("tv", &mut series)] {
        let (ranks, mut items): (Vec<usize>, Vec<DiscoverItem>) = group.drain(..).unzip();
        annotate(&state, &identity, &mut items, entity, false).await?;
        group.extend(ranks.into_iter().zip(items));
    }
    let mut titles: Vec<(usize, DiscoverItem)> = movies.into_iter().chain(series).collect();
    titles.sort_by_key(|(rank, _)| *rank);
    Ok(Json(DiscoverPerson {
        integration_id: integration.id,
        name: super::text(&person["name"]).unwrap_or_else(|| name.to_owned()),
        profile: super::titles::image_file(&person["profile_path"]),
        biography: super::titles::trimmed(&person["biography"], 16000),
        birthday: super::titles::trimmed(&person["birthday"], 10),
        deathday: super::titles::trimmed(&person["deathday"], 10),
        birthplace: super::text(&person["place_of_birth"]),
        titles: titles.into_iter().map(|(_, item)| item).collect(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_the_person_with_the_exact_name() {
        let found = json!({"results": [
            {"id": 1, "name": "Robin Vance Jr."},
            {"id": 2, "name": "robin vance"},
        ]});
        assert_eq!(matching_person(&found, "Robin Vance"), Some(2));
        assert_eq!(matching_person(&found, "Robin"), None);
    }

    #[test]
    fn best_known_titles_come_first_without_talk_shows_or_repeats() {
        let titles = credits(&json!({"combined_credits": {
            "cast": [
                {"id": 1, "media_type": "movie", "title": "Small role", "vote_count": 10},
                {"id": 2, "media_type": "tv", "name": "Big show", "vote_count": 900, "genre_ids": [18]},
                {"id": 3, "media_type": "tv", "name": "Late night", "vote_count": 5000, "genre_ids": [10767]},
                {"id": 4, "media_type": "movie", "title": "Making of", "character": "Self - Guest", "vote_count": 70}
            ],
            "crew": [
                {"id": 1, "media_type": "movie", "title": "Small role", "vote_count": 10},
                {"id": 2, "media_type": "movie", "title": "Directed", "vote_count": 40}
            ]
        }}));
        let names: Vec<&str> = titles.iter().map(|item| item.title.as_str()).collect();
        assert_eq!(names, ["Big show", "Directed", "Small role"]);
    }
}
