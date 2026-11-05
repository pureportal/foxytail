pub mod links;
mod refresh;

use crate::{AppState, error::ApiResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) use refresh::{enqueue_libraries, refresh_library};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, utoipa::ToSchema)]
pub struct TitleRating {
    pub source: String,
    pub value: f64,
    pub scale: u32,
    pub votes: Option<u32>,
}

pub(crate) fn valid_imdb(id: &str) -> bool {
    id.strip_prefix("tt").is_some_and(|digits| {
        (7..=10).contains(&digits.len()) && digits.bytes().all(|byte| byte.is_ascii_digit())
    })
}

pub(crate) fn imdb_sql(entity: &str, external_ids: &str, title_id: &str) -> String {
    let explicit = if entity == "movie" {
        format!("(SELECT imdb_id FROM movie_metadata_links WHERE movie_id={title_id}),")
    } else {
        String::new()
    };
    format!(
        "coalesce({explicit}{external_ids}->'imdb:{entity}'->>'id',(SELECT imdb_id FROM title_imdb_ids WHERE entity='{entity}' AND tmdb_id={external_ids}->'tmdb:{entity}'->>'id'))"
    )
}

pub(crate) fn score_sql(entity: &str, external_ids: &str, title_id: &str, source: &str) -> String {
    if source == "tmdb" {
        return format!(
            "(SELECT (details->>'rating')::float8 FROM title_details WHERE provider='tmdb' AND entity='{entity}' AND provider_id={external_ids}->'tmdb:{entity}'->>'id' AND NOT l.protected)"
        );
    }
    let imdb = imdb_sql(entity, external_ids, title_id);
    format!(
        "(SELECT (rating->>'value')::float8 FROM title_ratings r CROSS JOIN LATERAL jsonb_array_elements(r.ratings) rating WHERE r.entity='{entity}' AND r.imdb_id={imdb} AND rating->>'source'='{source}' AND NOT l.protected)"
    )
}

pub(crate) async fn load(
    state: &AppState,
    entity: &str,
    title: &Value,
) -> ApiResult<Vec<TitleRating>> {
    let imdb = imdb_sql(entity, "$1::jsonb", "$2::uuid");
    let query = format!(
        "SELECT ratings FROM title_ratings WHERE entity=$3 AND imdb_id={imdb} AND $2::uuid IS NOT NULL"
    );
    let ratings: Option<sqlx::types::Json<Vec<TitleRating>>> =
        sqlx::query_scalar(sqlx::AssertSqlSafe(query))
            .bind(&title["external_ids"])
            .bind(
                title["id"]
                    .as_str()
                    .and_then(|id| uuid::Uuid::parse_str(id).ok()),
            )
            .bind(entity)
            .fetch_optional(&state.db)
            .await?;
    Ok(ratings.map(|ratings| ratings.0).unwrap_or_default())
}

pub(crate) fn decode(value: &Value) -> Vec<TitleRating> {
    let mut ratings = Vec::new();
    for entry in value["Ratings"].as_array().into_iter().flatten() {
        let (source, scale, suffix) = match entry["Source"].as_str() {
            Some("Internet Movie Database") => ("imdb", 10, "/10"),
            Some("Rotten Tomatoes") => ("rotten_tomatoes", 100, "%"),
            Some("Metacritic") => ("metacritic", 100, "/100"),
            _ => continue,
        };
        let Some(number) = entry["Value"]
            .as_str()
            .and_then(|text| text.strip_suffix(suffix))
            .and_then(|number| number.parse::<f64>().ok())
            .filter(|number| number.is_finite() && (0.0..=scale as f64).contains(number))
        else {
            continue;
        };
        if ratings
            .iter()
            .any(|rating: &TitleRating| rating.source == source)
        {
            continue;
        }
        let votes = if source == "imdb" {
            value["imdbVotes"]
                .as_str()
                .and_then(|votes| votes.replace(',', "").parse().ok())
        } else {
            None
        };
        ratings.push(TitleRating {
            source: source.into(),
            value: number,
            scale,
            votes,
        });
    }
    ratings
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ratings_preserve_sources_scales_and_valid_zero_scores() {
        let ratings = decode(&json!({"imdbVotes":"1,234","Ratings":[
            {"Source":"Internet Movie Database","Value":"8.1/10"},
            {"Source":"Rotten Tomatoes","Value":"92%"},
            {"Source":"Metacritic","Value":"0/100"},
            {"Source":"Metacritic","Value":"88/100"},
            {"Source":"Unknown","Value":"9/10"}
        ]}));
        assert_eq!(ratings.len(), 3);
        assert_eq!(
            (ratings[0].value, ratings[0].scale, ratings[0].votes),
            (8.1, 10, Some(1234))
        );
        assert_eq!((ratings[1].value, ratings[1].scale), (92.0, 100));
        assert_eq!(ratings[2].value, 0.0);
    }

    #[test]
    fn invalid_scores_and_provider_identifiers_are_rejected() {
        for score in ["N/A", "NaN/10", "-1/10", "11/10", "8/100"] {
            assert!(
                decode(&json!({"Ratings":[{"Source":"Internet Movie Database","Value":score}]}))
                    .is_empty()
            );
        }
        assert!(valid_imdb("tt12345678"));
        for id in [
            "tt1",
            "tt1234567/x",
            "1234567",
            "ttabcdefgh",
            "tt12345678901",
        ] {
            assert!(!valid_imdb(id));
        }
    }
}
