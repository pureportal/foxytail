#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{extract::Query, http::header, response::IntoResponse, routing::get};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::collections::HashMap;
use uuid::Uuid;

async fn indexer(Query(query): Query<HashMap<String, String>>) -> axum::response::Response {
    let body = match query["t"].as_str() {
        "caps" => {
            "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><movie-search available='yes' supportedParams='q'/></searching><categories><category id='2000' name='Movies'><subcat id='2040' name='HD'/></category><category id='6000' name='XXX'><subcat id='6040' name='x264'/></category></categories></caps>"
        }
        _ => {
            "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='0'/></channel></rss>"
        }
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled Newznab boundary"]
async fn protected_requests_wait_for_a_protected_library_and_resume_once_one_exists() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("protected_wait_{}", Uuid::new_v4().simple());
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
            password: "Protected wait password".into(),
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
    let fixture_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let indexer_origin = format!("http://{}/indexer", fixture_listener.local_addr().unwrap());
    let fixture_server = tokio::spawn(async move {
        axum::serve(
            fixture_listener,
            axum::Router::new().route("/indexer/api", get(indexer)),
        )
        .await
        .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"owner","password":"Protected wait password"}))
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
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '10 minutes',settings_until=now()+interval '10 minutes'")
            .execute(&state.db)
            .await
            .unwrap();
        let added = call(
            Method::POST,
            "/integrations".into(),
            json!({"kind":"newznab","name":"Indexer","base_url":indexer_origin,"secret":"indexer-secret"}),
        )
        .await
        .unwrap();
        assert_eq!(added.status(), 200);
        let created: Value = call(
            Method::POST,
            "/requests".into(),
            json!({"kind":"movie","title":"A Dirty Cinderella Story","protected":true}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let request = created["id"].as_str().unwrap().to_owned();
        let detail = |request: &str| {
            call(Method::GET, format!("/requests/{request}"), Value::Null)
        };
        let waiting: Value = detail(&request).await.unwrap().json().await.unwrap();
        let waiting = &waiting["request"];
        assert_eq!(waiting["status"], "monitoring");
        assert_eq!(waiting["reason"], "library_folder_unavailable");
        assert_eq!(waiting["automatic_acquisition"], false);
        let monitors: i64 = sqlx::query_scalar("SELECT count(*) FROM request_search_monitors")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(monitors, 0);
        let folder = |name: &str| {
            let path = directory.path().join(name);
            std::fs::create_dir_all(&path).unwrap();
            path
        };
        let sweep = || async {
            jobs::enqueue(
                &state,
                "request_recovery",
                json!({}),
                format!("request_recovery:{}", Uuid::new_v4()),
            )
            .await
            .unwrap();
            for _ in 0..20 {
                if !job_dispatch::run_next(&state).await.unwrap() {
                    break;
                }
            }
        };
        let library = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Movies","managed":true,"folders":[{"kind":"movie","path":folder("Movies")},{"kind":"adult","path":folder("Adult")}]}),
        )
        .await
        .unwrap();
        assert_eq!(library.status(), 200);
        sweep().await;
        let unsorted: Value = detail(&request).await.unwrap().json().await.unwrap();
        assert_eq!(unsorted["request"]["reason"], "library_folder_unavailable");
        let private: Uuid = sqlx::query_scalar("SELECT id FROM libraries WHERE protected")
            .fetch_one(&state.db)
            .await
            .unwrap();
        let added = call(
            Method::POST,
            format!("/libraries/{private}/folders"),
            json!({"kind":"movie","path":folder("Adult Movies")}),
        )
        .await
        .unwrap();
        assert_eq!(added.status(), 200);
        sweep().await;
        let resumed: Value = detail(&request).await.unwrap().json().await.unwrap();
        let resumed = &resumed["request"];
        assert_eq!(resumed["status"], "monitoring");
        assert_eq!(resumed["reason"], Value::Null);
        assert_eq!(resumed["automatic_acquisition"], true);
        assert_eq!(resumed["activity"]["target_library"], "Movies (Private)");
        let reasons: Vec<Option<String>> = sqlx::query_scalar(
            "SELECT reason FROM request_history WHERE request_id=$1::uuid ORDER BY id",
        )
        .bind(&request)
        .fetch_all(&state.db)
        .await
        .unwrap();
        assert!(reasons.contains(&Some("library_folder_unavailable".into())));
        assert_eq!(reasons.last(), Some(&None));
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
