#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    routing::get,
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use uuid::Uuid;

type Calls = Arc<Mutex<Vec<String>>>;

fn item(title: &str, guid: &str, category: u32, password: bool) -> String {
    let password = if password {
        "<n:attr name='password' value='1'/>"
    } else {
        ""
    };
    format!(
        "<item><title>{title}</title><guid>{guid}</guid><n:attr name='category' value='{category}'/><n:attr name='size' value='1700000000'/>{password}</item>"
    )
}

fn page(total: usize, offset: usize, items: &[String]) -> String {
    format!(
        "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='{offset}' total='{total}'/>{}</channel></rss>",
        items.concat()
    )
}

async fn indexer(
    State(calls): State<Calls>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    let function = query["t"].as_str();
    let offset: usize = query
        .get("offset")
        .map_or(0, |value| value.parse().unwrap());
    if function != "caps" {
        calls.lock().unwrap().push(format!(
            "{function}|{}|{}|{offset}",
            query.get("q").map_or("", String::as_str),
            query.get("imdbid").map_or("", String::as_str),
        ));
    }
    let body = match (function, query.get("q").map(String::as_str)) {
        ("caps", _) => "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'><subcat id='2030' name='SD'/><subcat id='2040' name='HD'/></category></categories></caps>".to_owned(),
        ("movie", None) => page(2, 0, &[
            item("Test.Parody.2011.XXX.DVDRip.XviD-STARLETS", "dvdrip", 2030, false),
            item("Test.Parody.2011.1080p.BluRay.x264-LOCKED", "locked", 2040, true),
        ]),
        ("movie", Some(_)) => page(1, 0, &[item("Test.Parody.2011.720p.WEB.x264-TITLED", "titled", 2040, false)]),
        ("search", Some("Parody custom")) if offset == 0 => page(2, 0, &[item("Test.Parody.2011.576p.WEB.x264-FIRST", "first", 2030, false)]),
        ("search", Some("Parody custom")) => page(2, 1, &[item("Test.Parody.2011.576p.WEB.x264-SECOND", "second", 2030, false)]),
        _ => panic!("Unexpected indexer call {query:?}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled Newznab boundary"]
async fn owners_search_their_own_words_and_pick_releases_below_the_minimum() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("release_choice_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "owner".into(),
            password: "Release choice password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let calls: Calls = Arc::default();
    let fixture_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let indexer_origin = format!("http://{}/indexer", fixture_listener.local_addr().unwrap());
    let fixture_router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .with_state(calls.clone());
    let fixture_server = tokio::spawn(async move {
        axum::serve(fixture_listener, fixture_router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"owner","password":"Release choice password"}))
            .send()
            .await
            .unwrap();
        let cookie = login.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        let identity: Value = login.json().await.unwrap();
        let csrf = identity["csrf"].as_str().unwrap().to_owned();
        let call = |method: Method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .header("Cookie", &cookie)
                .header("X-CSRF-Token", &csrf)
                .json(&body)
                .send()
        };
        let finish_other_jobs = || async {
            sqlx::query("UPDATE jobs SET state='done' WHERE kind<>'provider_operation' AND state='queued'")
                .execute(&state.db)
                .await
                .unwrap();
        };
        let operate = |response: reqwest::Response| async {
            assert_eq!(response.status(), 202);
            let started: Value = response.json().await.unwrap();
            finish_other_jobs().await;
            assert!(job_dispatch::run_next(&state).await.unwrap());
            let operation: Value = call(
                Method::GET,
                format!("/provider-operations/{}", started["id"].as_str().unwrap()),
                Value::Null,
            )
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
            assert_eq!(operation["state"], "ready", "{operation}");
            operation
        };
        let indexer: Value = call(
            Method::POST,
            "/integrations".into(),
            json!({"kind":"newznab","name":"Indexer","base_url":indexer_origin,"secret":"indexer-secret"}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let indexer = indexer["id"].as_str().unwrap().to_owned();
        operate(
            call(
                Method::POST,
                format!("/integrations/{indexer}/capabilities"),
                Value::Null,
            )
            .await
            .unwrap(),
        )
        .await;
        let library_root = directory.path().join("movies");
        tokio::fs::create_dir_all(&library_root).await.unwrap();
        let library = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Movies","managed":true,"folders":[{"kind":"movie","path":library_root}]}),
        )
        .await
        .unwrap();
        assert_eq!(library.status(), 200, "{}", library.text().await.unwrap());
        let request: Value = call(
            Method::POST,
            "/requests".into(),
            json!({"kind":"movie","title":"Test Parody"}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let request = request["id"].as_str().unwrap().to_owned();
        let request_id: Uuid = request.parse().unwrap();
        sqlx::query("UPDATE requests SET source_metadata=$2 WHERE id=$1")
            .bind(request_id)
            .bind(json!({
                "provider":"tmdb",
                "reference":{"entity":"movie","id":"92060","locale":"en-US"},
                "fields":{"title":"Test Parody","year":2011,"runtime":90},
                "external_ids":{"imdb:movie":{"id":"tt1234567"}},
                "aliases":[],
                "fetched_at":"2026-01-01T00:00:00Z",
                "attribution":"TMDB"
            }))
            .execute(&state.db)
            .await
            .unwrap();
        let search_path = format!("/requests/{request}/release-search");

        let standard = operate(
            call(
                Method::POST,
                search_path.clone(),
                json!({"indexer_id":indexer,"resolution":1080}),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(
            calls.lock().unwrap().clone(),
            [
                "movie||1234567|0".to_owned(),
                "movie|Test Parody 2011||0".to_owned()
            ]
        );
        let candidates = standard["result"]["search"]["candidates"].as_array().unwrap();
        let find = |title: &str| {
            candidates
                .iter()
                .find(|candidate| candidate["release"]["title"] == title)
                .unwrap_or_else(|| panic!("{title} missing from {candidates:?}"))
                .clone()
        };
        let dvdrip = find("Test.Parody.2011.XXX.DVDRip.XviD-STARLETS");
        let locked = find("Test.Parody.2011.1080p.BluRay.x264-LOCKED");
        find("Test.Parody.2011.720p.WEB.x264-TITLED");
        assert_eq!(dvdrip["assessment"]["eligible"], false);
        let reasons = dvdrip["assessment"]["reasons"].to_string();
        assert!(
            reasons.contains("below_fallback_resolution"),
            "{reasons}"
        );
        assert!(!reasons.contains("title_mismatch"), "{reasons}");
        let queries: Vec<String> =
            sqlx::query_scalar("SELECT queries FROM release_searches WHERE request_id=$1")
                .bind(request_id)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(queries, ["tt1234567", "Test Parody 2011"]);

        let password = call(
            Method::POST,
            format!(
                "/requests/{request}/releases/{}/submit",
                locked["id"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await
        .unwrap();
        assert_eq!(password.status(), 409);
        let error: Value = password.json().await.unwrap();
        assert_eq!(error["error"], "release_rejected", "{error}");
        let chosen = call(
            Method::POST,
            format!(
                "/requests/{request}/releases/{}/submit",
                dvdrip["id"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await
        .unwrap();
        assert_eq!(chosen.status(), 202, "{}", chosen.text().await.unwrap());
        sqlx::query("UPDATE provider_operations SET state='cancelled' WHERE operation='release_submit'")
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE jobs SET state='done' WHERE state='queued'")
            .execute(&state.db)
            .await
            .unwrap();

        calls.lock().unwrap().clear();
        let invalid = call(
            Method::POST,
            search_path.clone(),
            json!({"indexer_id":indexer,"query":"x"}),
        )
        .await
        .unwrap();
        assert_eq!(invalid.status(), 400);
        let custom = operate(
            call(
                Method::POST,
                search_path.clone(),
                json!({"indexer_id":indexer,"query":"  Parody custom "}),
            )
            .await
            .unwrap(),
        )
        .await;
        let search = &custom["result"]["search"];
        assert_eq!(search["next_offset"], 1, "{search}");
        let search_id: Uuid = search["id"].as_str().unwrap().parse().unwrap();
        let (stored, queries): (Option<String>, Vec<String>) =
            sqlx::query_as("SELECT custom_query,queries FROM release_searches WHERE id=$1")
                .bind(search_id)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(stored.as_deref(), Some("Parody custom"));
        assert_eq!(queries, ["Parody custom"]);
        operate(
            call(
                Method::POST,
                format!("{search_path}/{search_id}/next"),
                json!({"offset":1}),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(
            calls.lock().unwrap().clone(),
            [
                "search|Parody custom||0".to_owned(),
                "search|Parody custom||1".to_owned()
            ]
        );
        let listed: Value = call(
            Method::GET,
            format!("/requests/{request}/releases?search_id={search_id}"),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(listed["items"].as_array().unwrap().len(), 2, "{listed}");
    })
    .catch_unwind()
    .await;
    fixture_server.abort();
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
