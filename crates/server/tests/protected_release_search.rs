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

type Searches = Arc<Mutex<Vec<(String, String)>>>;

fn item(guid: &str, title: &str, category: u32) -> String {
    format!(
        "<item><title>{title}</title><guid>{guid}</guid><n:attr name='category' value='{category}'/><n:attr name='size' value='500000000'/></item>"
    )
}

async fn indexer(
    State(searches): State<Searches>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    let body = match query["t"].as_str() {
        "caps" => "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><tv-search available='yes' supportedParams='q,season,ep'/></searching><categories><category id='5000' name='TV'><subcat id='5040' name='HD'/><subcat id='5070' name='Anime'/></category><category id='5100' name='TV - DE'><subcat id='5170' name='Anime'/></category><category id='6000' name='XXX'><subcat id='6030' name='XviD'/></category></categories></caps>".to_owned(),
        "search" => {
            searches
                .lock()
                .unwrap()
                .push((query["q"].clone(), query["cat"].clone()));
            let items = match query["q"].as_str() {
                "Oni Chichi" => [
                    item("first", "[Hentai] Oni Chichi - 01 [1080p]", 6030),
                    item("revenge", "Oni Chichi 2 Revenge - 01 [1080p]", 6030),
                ]
                .concat(),
                "Demon Father" => [
                    item("first", "[Hentai] Oni Chichi - 01 [1080p]", 6030),
                    item("second", "Oni Chichi - 02 [1080p]", 5070),
                ]
                .concat(),
                _ => String::new(),
            };
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='2'/>{items}</channel></rss>"
            )
        }
        function => panic!("Unexpected indexer function {function}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled Newznab boundary"]
async fn unlocked_owner_searches_protected_anime_with_romanized_titles() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("protected_search_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.download_roots = vec![directory.path().into()];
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
            username: "owner".into(),
            password: "Protected search password".into(),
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
    let searches: Searches = Arc::default();
    let fixture_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let indexer_origin = format!("http://{}/indexer", fixture_listener.local_addr().unwrap());
    let fixture_router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .with_state(searches.clone());
    let fixture_server = tokio::spawn(async move {
        axum::serve(fixture_listener, fixture_router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"owner","password":"Protected search password"}))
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
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .header("Cookie", &cookie)
                .header("X-CSRF-Token", identity["csrf"].as_str().unwrap())
                .json(&body)
                .send()
        };
        let unlock = |unlocked: bool| {
            sqlx::query("UPDATE sessions SET unlocked_until=CASE WHEN $1 THEN now()+interval '10 minutes' END,settings_until=now()+interval '10 minutes'")
                .bind(unlocked)
                .execute(&state.db)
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
        let indexer = indexer["id"].as_str().unwrap();
        unlock(true).await.unwrap();
        let request: Value = call(
            Method::POST,
            "/requests".into(),
            json!({"kind":"anime","title":"Oni Chichi","protected":true}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let request: Uuid = request["id"].as_str().unwrap().parse().unwrap();
        sqlx::query("UPDATE requests SET status='monitoring',source_metadata=$2 WHERE id=$1")
            .bind(request)
            .bind(json!({
                "provider":"tmdb",
                "reference":{"entity":"tv","id":"88568","locale":"en-US"},
                "fields":{"title":"Oni Chichi","original_title":"鬼父","year":2009},
                "external_ids":{},
                "aliases":["Oni Chichi","鬼父","Похотливый папаша","Demon Father","Oni-Chichi"],
                "fetched_at":"2026-01-01T00:00:00Z",
                "attribution":"TMDB"
            }))
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("DELETE FROM request_episodes WHERE request_id=$1")
            .bind(request)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode) VALUES($1,1,1),($1,1,2)")
            .bind(request)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&state.db)
            .await
            .unwrap();
        let search_path = format!("/requests/{request}/release-search");
        let body = json!({"indexer_id":indexer});
        let started = call(Method::POST, search_path.clone(), body.clone())
            .await
            .unwrap();
        assert_eq!(started.status(), 202);
        let operation: Value = started.json().await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let operation: Value = call(
            Method::GET,
            format!("/provider-operations/{}", operation["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(operation["state"], "ready", "{operation}");
        assert_eq!(
            *searches.lock().unwrap(),
            [
                ("Oni Chichi".to_owned(), "5070,5170,6000".to_owned()),
                ("Demon Father".to_owned(), "5070,5170,6000".to_owned()),
            ]
        );
        let search = &operation["result"]["search"];
        assert_eq!(search["total"], 3);
        assert!(search["next_offset"].is_null());
        let candidates = search["candidates"].as_array().unwrap();
        let mut eligible: Vec<(String, Value, Value)> = candidates
            .iter()
            .filter(|candidate| candidate["assessment"]["eligible"] == true)
            .map(|candidate| {
                (
                    candidate["release"]["title"].as_str().unwrap().to_owned(),
                    candidate["release"]["season"].clone(),
                    candidate["release"]["episode"].clone(),
                )
            })
            .collect();
        eligible.sort_by(|left, right| left.0.cmp(&right.0));
        assert_eq!(
            eligible,
            [
                ("Oni Chichi - 02 [1080p]".to_owned(), json!(1), json!(2)),
                ("[Hentai] Oni Chichi - 01 [1080p]".to_owned(), json!(1), json!(1)),
            ]
        );
        let releases: Value = call(Method::GET, format!("/requests/{request}/releases"), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(releases["items"].as_array().unwrap().len(), 3);
        let events: i64 = sqlx::query_scalar("SELECT count(*) FROM events WHERE kind='request_releases' AND protected")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(events, 1);
        let incoming = directory.path().join("incoming");
        let private_root = directory.path().join("private");
        let public_root = directory.path().join("public");
        for root in [&incoming, &private_root, &public_root] {
            tokio::fs::create_dir_all(root).await.unwrap();
        }
        let downloader: Value = call(
            Method::POST,
            "/integrations".into(),
            json!({"kind":"sabnzbd","name":"Downloader","base_url":indexer_origin,"secret":"downloader-secret","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let mut libraries = Vec::new();
        for (name, root, protected) in [("Private", &private_root, true), ("Public", &public_root, false)] {
            let library: Value = call(
                Method::POST,
                "/libraries".into(),
                json!({"name":name,"managed":true,"protected":protected,"folders":[{"kind":"anime","path":root}]}),
            )
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
            libraries.push(library["id"].as_str().unwrap().to_owned());
        }
        let monitor = |library: &str| {
            json!({
                "generation":null,
                "policy":{},
                "enabled":true,
                "interval_seconds":3600,
                "next_search_at":chrono::Utc::now()+chrono::Duration::hours(1),
                "automatic":{"downloader_id":downloader["id"],"library_id":library}
            })
        };
        let monitor_path = format!("/requests/{request}/search-monitor");
        assert_eq!(
            call(Method::PUT, monitor_path.clone(), monitor(&libraries[1]))
                .await
                .unwrap()
                .status(),
            404
        );
        let saved = call(Method::PUT, monitor_path.clone(), monitor(&libraries[0]))
            .await
            .unwrap();
        assert_eq!(saved.status(), 200);
        let detail: Value = call(Method::GET, format!("/requests/{request}"), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(detail["request"]["automatic_acquisition"], true);
        assert_eq!(detail["request"]["activity"]["target_library"], "Private");
        unlock(false).await.unwrap();
        assert_eq!(
            call(Method::POST, search_path, body).await.unwrap().status(),
            404
        );
        assert_eq!(
            call(Method::GET, format!("/requests/{request}/releases"), Value::Null)
                .await
                .unwrap()
                .status(),
            404
        );
        assert_eq!(
            call(Method::GET, format!("/requests/{request}/search-monitor"), Value::Null)
                .await
                .unwrap()
                .status(),
            404
        );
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
