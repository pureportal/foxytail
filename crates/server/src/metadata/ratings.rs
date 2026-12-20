pub mod links;
mod refresh;

use crate::{AppState, error::ApiResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) use refresh::{enqueue_libraries, provider_ratings, refresh_library};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TitleRating {
    pub source: String,
    pub value: f64,
    pub scale: u32,
    pub votes: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RatingScore {
    Median,
    Critics,
    Audience,
    Tmdb,
    Imdb,
}

pub(crate) const CRITIC_SOURCES: [&str; 3] = ["rotten_tomatoes", "metacritic", "rogerebert"];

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

fn entries_sql(entity: &str, external_ids: &str, title_id: &str) -> String {
    let imdb = imdb_sql(entity, external_ids, title_id);
    format!(
        "SELECT 'tmdb' AS source,(d.details->>'rating')::float8 AS value,10::float8 AS scale,(d.details->>'votes')::int AS votes FROM title_details d WHERE d.provider='tmdb' AND d.entity='{entity}' AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id' AND d.details->>'rating' IS NOT NULL UNION ALL SELECT rating->>'source',(rating->>'value')::float8,(rating->>'scale')::float8,(rating->>'votes')::int FROM title_ratings r CROSS JOIN LATERAL jsonb_array_elements(r.ratings) rating WHERE r.entity='{entity}' AND r.imdb_id={imdb} AND rating->>'source'<>'tmdb'"
    )
}

pub(crate) fn ratings_sql(entity: &str, external_ids: &str, title_id: &str) -> String {
    let entries = entries_sql(entity, external_ids, title_id);
    format!(
        "(SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('source',e.source,'value',e.value,'scale',e.scale::int,'votes',e.votes)) ORDER BY e.source<>'tmdb',e.source),'[]'::jsonb) FROM ({entries}) e)"
    )
}

fn combined_sql(entity: &str, external_ids: &str, title_id: &str, group: &str) -> String {
    let entries = entries_sql(entity, external_ids, title_id);
    let critics = CRITIC_SOURCES
        .iter()
        .map(|source| format!("'{source}'"))
        .collect::<Vec<_>>()
        .join(",");
    let condition = match group {
        "critics" => format!(" AND e.source IN ({critics})"),
        "audience" => format!(" AND e.source NOT IN ({critics})"),
        _ => String::new(),
    };
    format!(
        "(SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY e.value*10/e.scale) FROM ({entries}) e WHERE e.scale>0{condition})"
    )
}

pub(crate) fn filter_sql(
    entity: &str,
    external_ids: &str,
    title_id: &str,
    parameter: &str,
) -> String {
    format!(
        "CASE {parameter}->>'rating_source' WHEN 'critics' THEN {} WHEN 'audience' THEN {} WHEN 'tmdb' THEN {} WHEN 'imdb' THEN {} ELSE {} END",
        combined_sql(entity, external_ids, title_id, "critics"),
        combined_sql(entity, external_ids, title_id, "audience"),
        score_sql(entity, external_ids, title_id, "tmdb"),
        score_sql(entity, external_ids, title_id, "imdb"),
        combined_sql(entity, external_ids, title_id, "median"),
    )
}

pub(crate) fn score_sql(entity: &str, external_ids: &str, title_id: &str, source: &str) -> String {
    if matches!(source, "median" | "critics" | "audience") {
        return combined_sql(entity, external_ids, title_id, source);
    }
    if source == "tmdb" {
        return format!(
            "(SELECT (details->>'rating')::float8 FROM title_details WHERE provider='tmdb' AND entity='{entity}' AND provider_id={external_ids}->'tmdb:{entity}'->>'id')"
        );
    }
    let imdb = imdb_sql(entity, external_ids, title_id);
    format!(
        "(SELECT (rating->>'value')::float8 FROM title_ratings r CROSS JOIN LATERAL jsonb_array_elements(r.ratings) rating WHERE r.entity='{entity}' AND r.imdb_id={imdb} AND rating->>'source'='{source}')"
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

pub(crate) fn decode_mdblist(value: &Value) -> Vec<TitleRating> {
    let mut ratings: Vec<TitleRating> = Vec::new();
    for entry in value["ratings"].as_array().into_iter().flatten() {
        let (source, scale) = match entry["source"].as_str() {
            Some("imdb") => ("imdb", 10),
            Some("tomatoes") => ("rotten_tomatoes", 100),
            Some("popcorn") => ("rotten_tomatoes_audience", 100),
            Some("metacritic") => ("metacritic", 100),
            Some("metacriticuser") => ("metacritic_users", 10),
            Some("trakt") => ("trakt", 100),
            Some("letterboxd") => ("letterboxd", 5),
            Some("rogerebert") => ("rogerebert", 4),
            Some("myanimelist") => ("myanimelist", 10),
            _ => continue,
        };
        let Some(value) = entry["value"]
            .as_f64()
            .filter(|value| value.is_finite() && *value > 0.0 && *value <= f64::from(scale))
        else {
            continue;
        };
        if ratings.iter().any(|rating| rating.source == source) {
            continue;
        }
        ratings.push(TitleRating {
            source: source.into(),
            value,
            scale,
            votes: entry["votes"]
                .as_u64()
                .and_then(|votes| u32::try_from(votes).ok()),
        });
    }
    ratings
}

pub(crate) fn median(ratings: &[TitleRating]) -> Option<f64> {
    let mut scores: Vec<f64> = ratings
        .iter()
        .filter(|rating| rating.scale > 0)
        .map(|rating| rating.value * 10.0 / f64::from(rating.scale))
        .collect();
    scores.sort_by(f64::total_cmp);
    let middle = scores.len() / 2;
    match scores.len() {
        0 => None,
        length if length % 2 == 1 => Some(scores[middle]),
        _ => Some((scores[middle - 1] + scores[middle]) / 2.0),
    }
}

pub(crate) fn merge(mut ratings: Vec<TitleRating>, extra: Vec<TitleRating>) -> Vec<TitleRating> {
    for rating in extra {
        if !ratings
            .iter()
            .any(|existing| existing.source == rating.source)
        {
            ratings.push(rating);
        }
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
    fn mdblist_sources_map_to_their_own_scales_and_skip_missing_scores() {
        let ratings = decode_mdblist(&json!({"ratings":[
            {"source":"imdb","value":8.7,"votes":2154421},
            {"source":"tmdb","value":82},
            {"source":"tomatoes","value":83},
            {"source":"popcorn","value":85},
            {"source":"metacritic","value":73},
            {"source":"metacriticuser","value":8.9},
            {"source":"trakt","value":87},
            {"source":"letterboxd","value":4.2},
            {"source":"rogerebert","value":3.5},
            {"source":"myanimelist","value":null},
            {"source":"letterboxd","value":0},
            {"source":"trakt","value":120},
            {"source":"unknown","value":5}
        ]}));
        let sources: Vec<_> = ratings
            .iter()
            .map(|rating| (rating.source.as_str(), rating.scale))
            .collect();
        assert_eq!(
            sources,
            [
                ("imdb", 10),
                ("rotten_tomatoes", 100),
                ("rotten_tomatoes_audience", 100),
                ("metacritic", 100),
                ("metacritic_users", 10),
                ("trakt", 100),
                ("letterboxd", 5),
                ("rogerebert", 4)
            ]
        );
        assert_eq!(ratings[0].votes, Some(2154421));
        assert_eq!(ratings[6].value, 4.2);
    }

    #[tokio::test]
    #[ignore = "Uses configured PostgreSQL with transaction-local fixtures; starts no servers"]
    async fn combined_scores_normalize_every_source_and_split_critics_from_audiences() {
        use sqlx::Connection;
        dotenvy::dotenv().ok();
        let config = crate::config::Config::load().unwrap();
        let mut connection = sqlx::PgConnection::connect_with(&config.database)
            .await
            .unwrap();
        let mut transaction = connection.begin().await.unwrap();
        for table in [
            "title_details(provider text,entity text,provider_id text,details jsonb)",
            "title_ratings(entity text,imdb_id text,ratings jsonb)",
            "title_imdb_ids(entity text,tmdb_id text,imdb_id text)",
            "movie_metadata_links(movie_id uuid,imdb_id text)",
        ] {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "CREATE TEMP TABLE {table} ON COMMIT DROP"
            )))
            .execute(&mut *transaction)
            .await
            .unwrap();
        }
        sqlx::query("INSERT INTO title_details VALUES('tmdb','movie','603',$1)")
            .bind(json!({"rating":8.2,"votes":100}))
            .execute(&mut *transaction)
            .await
            .unwrap();
        sqlx::query("INSERT INTO title_ratings VALUES('movie','tt0133093',$1)")
            .bind(json!([
                {"source":"imdb","value":8.7,"scale":10,"votes":5},
                {"source":"rotten_tomatoes","value":83,"scale":100},
                {"source":"metacritic","value":73,"scale":100},
                {"source":"letterboxd","value":4.2,"scale":5},
                {"source":"tmdb","value":82,"scale":100}
            ]))
            .execute(&mut *transaction)
            .await
            .unwrap();
        let columns = [
            ratings_sql("movie", "w.external_ids", "w.id"),
            score_sql("movie", "w.external_ids", "w.id", "median"),
            score_sql("movie", "w.external_ids", "w.id", "critics"),
            score_sql("movie", "w.external_ids", "w.id", "audience"),
            filter_sql("movie", "w.external_ids", "w.id", "$1::jsonb"),
            filter_sql("movie", "w.external_ids", "w.id", "$2::jsonb"),
        ];
        let query = format!(
            "SELECT {} FROM (VALUES (gen_random_uuid(),$3::jsonb)) w(id,external_ids)",
            columns.join(",")
        );
        let ids = json!({"tmdb:movie":{"id":"603"},"imdb:movie":{"id":"tt0133093"}});
        let row: (Value, f64, f64, f64, f64, f64) =
            sqlx::query_as(sqlx::AssertSqlSafe(query.clone()))
                .bind(json!({"rating_source":"critics"}))
                .bind(json!({}))
                .bind(&ids)
                .fetch_one(&mut *transaction)
                .await
                .unwrap();
        let sources: Vec<_> = row
            .0
            .as_array()
            .unwrap()
            .iter()
            .map(|rating| rating["source"].clone())
            .collect();
        assert_eq!(
            sources,
            [
                "tmdb",
                "imdb",
                "letterboxd",
                "metacritic",
                "rotten_tomatoes"
            ]
        );
        assert_eq!(row.0[0]["votes"], 100);
        let close = |actual: f64, expected: f64| {
            assert!((actual - expected).abs() < 1e-9, "{actual} != {expected}")
        };
        close(row.1, 8.3);
        close(row.2, 7.8);
        close(row.3, 8.4);
        close(row.4, 7.8);
        close(row.5, 8.3);
    }

    #[test]
    fn median_normalizes_every_scale() {
        let rating = |source: &str, value: f64, scale: u32| TitleRating {
            source: source.into(),
            value,
            scale,
            votes: None,
        };
        assert_eq!(median(&[]), None);
        assert_eq!(median(&[rating("tmdb", 7.4, 10)]), Some(7.4));
        let odd = [
            rating("tmdb", 8.2, 10),
            rating("rotten_tomatoes", 60.0, 100),
            rating("letterboxd", 3.5, 5),
        ];
        assert_eq!(median(&odd), Some(7.0));
        let even = [rating("imdb", 6.0, 10), rating("metacritic", 80.0, 100)];
        assert_eq!(median(&even), Some(7.0));
    }

    #[test]
    fn merging_keeps_the_first_rating_per_source() {
        let rating = |source: &str, value: f64| TitleRating {
            source: source.into(),
            value,
            scale: 10,
            votes: None,
        };
        let merged = merge(
            vec![rating("imdb", 8.1)],
            vec![rating("imdb", 7.0), rating("trakt", 8.0)],
        );
        assert_eq!(merged, vec![rating("imdb", 8.1), rating("trakt", 8.0)]);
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
