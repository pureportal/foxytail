use super::*;
use serde_json::json;
use sqlx::Connection;

#[derive(Debug, Deserialize)]
struct Filters {
    #[serde(default, deserialize_with = "related::selection")]
    related: Option<related::RelatedFilter>,
    #[serde(default, deserialize_with = "selection")]
    genres: Vec<String>,
    #[serde(default, deserialize_with = "selection")]
    tags: Vec<String>,
}

#[test]
fn related_filters_validate_fields_names_and_roles() {
    for value in [
        json!({"field":"cast","value":"  A & B, 日本語  "}),
        json!({"field":"crew","value":"Name","role":"Director"}),
        json!({"field":"collection","value":"Collection ".repeat(27)}),
    ] {
        let filters: Filters =
            serde_json::from_value(json!({"related":value.to_string()})).unwrap();
        assert!(!filters.related.unwrap().value.starts_with(' '));
    }
    for value in [
        json!(null),
        json!([]),
        json!({"field":"unknown","value":"Name"}),
        json!({"field":"cast","value":""}),
        json!({"field":"cast","value":"bad\nname"}),
        json!({"field":"cast","value":"x".repeat(301)}),
        json!({"field":"crew","value":"Name"}),
        json!({"field":"studios","value":"Name","role":"Director"}),
    ] {
        assert!(serde_json::from_value::<Filters>(json!({"related":value.to_string()})).is_err());
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL with transaction-local fixtures; starts no servers"]
async fn related_titles_include_ensemble_members_and_match_exact_credits() {
    dotenvy::dotenv().ok();
    let config = crate::config::Config::load().unwrap();
    let mut connection = sqlx::PgConnection::connect_with(&config.database)
        .await
        .unwrap();
    let mut transaction = connection.begin().await.unwrap();
    sqlx::query("CREATE TEMP TABLE title_details(provider text,entity text,provider_id text,details jsonb) ON COMMIT DROP")
        .execute(&mut *transaction).await.unwrap();
    let first = json!({
        "cast":[{"name":"Other actor"},{"name":"A & B, 日本語"}],
        "crew":[{"name":"Pat","role":"Director"}],
        "studios":["Other studio","100% Studio"], "networks":["Network"],
        "countries":["Germany"], "collection":"A collection", "original_language":"de"
    });
    let second = json!({"cast":[{"name":"A & B, 日本語"}],"crew":[{"name":"Pat","role":"Writer"}]});
    for entity in ["movie", "tv"] {
        for (id, details) in [("1", &first), ("2", &second)] {
            sqlx::query("INSERT INTO title_details VALUES('tmdb',$1,$2,$3)")
                .bind(entity)
                .bind(id)
                .bind(details)
                .execute(&mut *transaction)
                .await
                .unwrap();
        }
        let condition = related::condition(entity, "l.external_ids", "$1");
        let sql = format!(
            "WITH l(id,external_ids,protected) AS (VALUES
            (1,$2::jsonb,false),(2,$3::jsonb,false),(3,$2::jsonb,true),(4,'{{}}'::jsonb,false))
            SELECT l.id FROM l WHERE {condition} ORDER BY l.id"
        );
        for (filter, expected) in [
            (None, vec![1, 2, 3, 4]),
            (
                Some(json!({"field":"cast","value":"a & b, 日本語"})),
                vec![1, 2, 3],
            ),
            (Some(json!({"field":"cast","value":"A & B"})), vec![]),
            (
                Some(json!({"field":"crew","value":"Pat","role":"director"})),
                vec![1, 3],
            ),
            (
                Some(json!({"field":"crew","value":"Pat","role":"Writer"})),
                vec![2],
            ),
            (
                Some(json!({"field":"studios","value":"100% Studio"})),
                vec![1, 3],
            ),
            (Some(json!({"field":"studios","value":"%"})), vec![]),
            (
                Some(json!({"field":"networks","value":"Network"})),
                vec![1, 3],
            ),
            (
                Some(json!({"field":"countries","value":"Germany"})),
                vec![1, 3],
            ),
            (
                Some(json!({"field":"collection","value":"A collection"})),
                vec![1, 3],
            ),
            (
                Some(json!({"field":"original_language","value":"de"})),
                vec![1, 3],
            ),
            (Some(json!({"field":"cast","value":"' OR true --"})), vec![]),
        ] {
            let ids: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
                .bind(filter)
                .bind(json!({format!("tmdb:{entity}"):{"id":"1"}}))
                .bind(json!({format!("tmdb:{entity}"):{"id":"2"}}))
                .fetch_all(&mut *transaction)
                .await
                .unwrap();
            assert_eq!(ids, expected);
        }
    }
    transaction.rollback().await.unwrap();
}

#[derive(Debug, Deserialize)]
struct Refined {
    #[serde(default, deserialize_with = "refinement")]
    refine: Option<Refinement>,
}

#[test]
fn refinements_decode_and_reject_out_of_range_values() {
    let decoded: Refined = serde_json::from_value(json!({"refine": r#"{"any_genre":true,"exclude_genres":["Horror"],"rating_min":7.5,"runtime_max":120,"favorites":true,"added_days":30}"#})).unwrap();
    let refinement = decoded.refine.unwrap();
    assert!(refinement.any_genre && refinement.favorites);
    assert_eq!(refinement.exclude_genres, ["Horror"]);
    assert_eq!(refinement.runtime_max, Some(120));
    for invalid in [
        r#"{"rating_min":11}"#,
        r#"{"runtime_min":120,"runtime_max":90}"#,
        r#"{"runtime_max":0}"#,
        r#"{"added_days":0}"#,
        r#"{"exclude_genres":[" "]}"#,
        r#"{"unknown":true}"#,
        "[]",
    ] {
        assert!(
            serde_json::from_value::<Refined>(json!({ "refine": invalid })).is_err(),
            "{invalid}"
        );
    }
}

#[test]
fn selections_decode_json_arrays_and_reject_invalid_values() {
    for value in [
        "null",
        "\"Drama\"",
        "[1]",
        "[\"\"]",
        "[\"  \"]",
        "[\"space\\ntime\"]",
        "invalid",
    ] {
        assert!(serde_json::from_value::<Filters>(json!({"tags":value})).is_err());
    }
    for values in [vec!["x".repeat(201)], vec!["tag".into(); 11]] {
        assert!(
            serde_json::from_value::<Filters>(
                json!({"tags":serde_json::to_string(&values).unwrap()})
            )
            .is_err()
        );
    }
    let mut url = url::Url::parse("http://localhost/movies").unwrap();
    url.query_pairs_mut()
        .append_pair("genres", r#"["Drama","Science Fiction"]"#)
        .append_pair(
            "tags",
            r#"[" Space & Time ","space & time","a,b","日本語"]"#,
        );
    let axum::extract::Query(filters) =
        axum::extract::Query::<Filters>::try_from_uri(&url.as_str().parse().unwrap()).unwrap();
    assert_eq!(filters.genres, ["Drama", "Science Fiction"]);
    assert_eq!(filters.tags, ["Space & Time", "a,b", "日本語"]);
    let empty: Filters = serde_json::from_value(json!({})).unwrap();
    assert!(empty.tags.is_empty() && empty.genres.is_empty());
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL with transaction-local fixtures; starts no servers"]
async fn multiple_tags_and_genres_intersect() {
    dotenvy::dotenv().ok();
    let config = crate::config::Config::load().unwrap();
    let mut connection = sqlx::PgConnection::connect_with(&config.database)
        .await
        .unwrap();
    let mut transaction = connection.begin().await.unwrap();
    sqlx::query("CREATE TEMP TABLE title_details(provider text,entity text,provider_id text,details jsonb) ON COMMIT DROP")
        .execute(&mut *transaction).await.unwrap();
    for entity in ["movie", "tv"] {
        for (id, keywords) in [
            (
                "42",
                json!(["Space & Time", "100% real", "a_b", "a,b", "日本語"]),
            ),
            ("43", json!(["space & time", "spacetime"])),
        ] {
            sqlx::query("INSERT INTO title_details VALUES('tmdb',$1,$2,$3)")
                .bind(entity)
                .bind(id)
                .bind(json!({"keywords":keywords}))
                .execute(&mut *transaction)
                .await
                .unwrap();
        }
        let condition = title_condition(
            "l.title",
            &crate::metadata::details::keywords_sql(entity, "l.external_ids"),
            "$1",
            "$2",
        );
        let genres = genre_condition("l.metadata", "$5", "$6::jsonb");
        let refined = refinement_condition(
            "$6::jsonb",
            RefinementColumns {
                metadata: "l.metadata",
                rating: "(l.id*2)::float8",
                runtime: "(l.id*30)::float8",
                added: "now()",
                favorite: "(l.id=2)",
            },
        );
        let sql = format!(
            "WITH l(id,title,external_ids,protected,metadata) AS (VALUES
            (1,'First',$3::jsonb,false,'{{\"genres\":[\"Drama\",\"Science Fiction\"]}}'::jsonb),
            (2,'Second',$4::jsonb,false,'{{\"genres\":[\"Drama\"]}}'::jsonb),
            (3,'Space & Time','{{}}'::jsonb,false,'{{\"genres\":[\"Science Fiction\",\"Romance\"]}}'::jsonb),
            (4,'Protected',$3::jsonb,true,'{{\"genres\":[\"Drama\",\"Science Fiction\"]}}'::jsonb),
            (5,'Missing','{{}}'::jsonb,false,'{{}}'::jsonb))
            SELECT l.id FROM l WHERE {condition} AND {genres} AND {refined} ORDER BY l.id"
        );
        let none = serde_json::Value::Null;
        for (query, tags, genres, expected) in [
            ("", vec![], vec![], vec![1, 2, 3, 4, 5]),
            ("SPACE & TIME", vec![], vec![], vec![1, 2, 3, 4]),
            ("", vec!["SPACE & TIME"], vec![], vec![1, 2, 4]),
            ("", vec!["space & time", "100% real"], vec![], vec![1, 4]),
            ("", vec!["space & time", "missing"], vec![], vec![]),
            (
                "",
                vec!["space & time"],
                vec!["drama", "science fiction"],
                vec![1, 4],
            ),
            ("", vec![], vec!["Drama", "Science Fiction"], vec![1, 4]),
            ("", vec![], vec!["Romance", "Drama"], vec![]),
            ("", vec!["a,b", "日本語"], vec!["Drama"], vec![1, 4]),
            ("Second", vec!["space & time"], vec!["Drama"], vec![2]),
            ("%", vec![], vec![], vec![1, 4]),
            ("_", vec![], vec![], vec![1, 4]),
            ("' OR true --", vec![], vec![], vec![]),
            ("Protected", vec!["space & time"], vec![], vec![4]),
        ] {
            let ids: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
                .bind(query)
                .bind(&tags)
                .bind(json!({format!("tmdb:{entity}"): {"id":"42"}}))
                .bind(json!({format!("tmdb:{entity}"): {"id":"43"}}))
                .bind(&genres)
                .bind(&none)
                .fetch_all(&mut *transaction)
                .await
                .unwrap();
            assert_eq!(ids, expected, "{entity}: {query:?}, {tags:?}, {genres:?}");
        }
        for (genres, refinement, expected) in [
            (
                vec!["Romance", "Drama"],
                json!({"any_genre":true}),
                vec![1, 2, 3, 4],
            ),
            (vec![], json!({"exclude_genres":["drama"]}), vec![3, 5]),
            (
                vec!["Science Fiction"],
                json!({"exclude_genres":["Romance"]}),
                vec![1, 4],
            ),
            (vec![], json!({"rating_min":6.0}), vec![3, 4, 5]),
            (
                vec![],
                json!({"runtime_min":60,"runtime_max":90}),
                vec![2, 3],
            ),
            (vec![], json!({"favorites":true}), vec![2]),
            (vec![], json!({"added_days":7}), vec![1, 2, 3, 4, 5]),
        ] {
            let ids: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
                .bind("")
                .bind(Vec::<String>::new())
                .bind(json!({format!("tmdb:{entity}"): {"id":"42"}}))
                .bind(json!({format!("tmdb:{entity}"): {"id":"43"}}))
                .bind(&genres)
                .bind(&refinement)
                .fetch_all(&mut *transaction)
                .await
                .unwrap();
            assert_eq!(ids, expected, "{entity}: {genres:?}, {refinement}");
        }
    }
    transaction.rollback().await.unwrap();
}
