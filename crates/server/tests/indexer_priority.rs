#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;

use axum::{
    Json,
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    routing::{get, post},
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

const CAPS: &str = "<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'/></categories></caps>";

#[derive(Clone, Default)]
struct Provider {
    stocked: Arc<Mutex<HashSet<&'static str>>>,
    searches: Arc<Mutex<Vec<&'static str>>>,
    grabs: Arc<Mutex<Vec<&'static str>>>,
    posts: Arc<Mutex<usize>>,
}

impl Provider {
    fn stock(&self, indexers: &[&'static str]) {
        *self.stocked.lock().unwrap() = indexers.iter().copied().collect();
        self.searches.lock().unwrap().clear();
    }

    fn searched(&self) -> Vec<&'static str> {
        self.searches.lock().unwrap().clone()
    }
}

fn respond(
    provider: &Provider,
    name: &'static str,
    query: &HashMap<String, String>,
) -> axum::response::Response {
    assert_eq!(query["apikey"], format!("{name}-key"));
    let body = match query["t"].as_str() {
        "caps" => CAPS.to_owned(),
        "movie" => {
            provider.searches.lock().unwrap().push(name);
            let rows = if provider.stocked.lock().unwrap().contains(name) {
                format!(
                    "<item><title>Priority.Movie.1080p-TEAM</title><guid>{name}-release</guid><n:attr name='size' value='1024'/><n:attr name='category' value='2000'/><n:attr name='imdbid' value='tt0012345'/></item>"
                )
            } else {
                String::new()
            };
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='{}'/>{rows}</channel></rss>",
                usize::from(!rows.is_empty())
            )
        }
        "get" => {
            assert_eq!(query["id"], format!("{name}-release"));
            provider.grabs.lock().unwrap().push(name);
            include_str!("fixtures/valid.nzb").to_owned()
        }
        function => panic!("Unexpected indexer function {function}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn first(
    State(provider): State<Provider>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    respond(&provider, "first", &query)
}

async fn second(
    State(provider): State<Provider>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    respond(&provider, "second", &query)
}

async fn downloader(State(provider): State<Provider>) -> axum::response::Response {
    *provider.posts.lock().unwrap() += 1;
    Json(json!({"status":true,"nzo_ids":[Uuid::new_v4()]})).into_response()
}

async fn run_kind(state: &media_server::AppState, kind: &str) {
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").bind(kind).execute(&state.db).await.unwrap();
    assert!(
        job_dispatch::run_next(state).await.unwrap(),
        "No {kind} job ran"
    );
}

#[derive(Debug, PartialEq, sqlx::FromRow)]
struct Cursor {
    indexer_id: Option<Uuid>,
    last_error: Option<String>,
    soon: bool,
}

async fn cursor(state: &media_server::AppState, request: Uuid) -> Cursor {
    sqlx::query_as("SELECT indexer_id,last_error,next_search_at<clock_timestamp()+interval '1 minute' soon FROM request_search_monitors WHERE request_id=$1")
        .bind(request)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

async fn selected(state: &media_server::AppState, request: Uuid) -> Vec<Uuid> {
    sqlx::query_scalar("SELECT indexer_id FROM automatic_acquisitions WHERE request_id=$1")
        .bind(request)
        .fetch_all(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/SABnzbd HTTP boundaries"]
async fn scheduled_searches_follow_indexer_priority_and_fall_back_when_nothing_matches() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("indexer_priority_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.download_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            username: "admin".into(),
            password: "Indexer priority password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let (account, profile): (Uuid, Uuid) = sqlx::query_as("SELECT account_id,id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Priority tests", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let provider = Provider::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let provider_origin = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/first/api", get(first))
        .route("/second/api", get(second))
        .route("/downloader/api", post(downloader))
        .with_state(provider.clone());
    let boundary = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let state = &state;
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        let call = &call;
        let mut indexers = Vec::new();
        for name in ["first", "second"] {
            let created: Value = call(
                Method::POST,
                "/integrations".into(),
                json!({"kind":"newznab","name":name,"base_url":format!("{provider_origin}/{name}"),"secret":format!("{name}-key")}),
            )
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
            indexers.push(created["id"].as_str().unwrap().parse::<Uuid>().unwrap());
        }
        let [first, second] = [indexers[0], indexers[1]];
        let listed = || async move {
            let listed: Vec<Value> = call(Method::GET, "/integrations".into(), Value::Null)
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            listed
                .iter()
                .filter(|entry| entry["kind"] == "newznab")
                .map(|entry| entry["id"].as_str().unwrap().parse::<Uuid>().unwrap())
                .collect::<Vec<_>>()
        };
        assert_eq!(listed().await, [first, second]);
        let reorder = |order: Vec<Uuid>| call(Method::PUT, "/indexer-priority".into(), json!({"indexer_ids":order}));
        assert_eq!(reorder(vec![second, first]).await.unwrap().status(), 204);
        assert_eq!(listed().await, [second, first]);
        for invalid in [vec![second], vec![second, second], vec![first, second, Uuid::new_v4()]] {
            assert_eq!(reorder(invalid).await.unwrap().status(), 400);
        }
        assert_eq!(listed().await, [second, first]);
        assert_eq!(reorder(vec![first, second]).await.unwrap().status(), 204);
        assert_eq!(listed().await, [first, second]);

        let incoming = directory.path().join("incoming");
        let root = directory.path().join("movies");
        tokio::fs::create_dir_all(&incoming).await.unwrap();
        tokio::fs::create_dir_all(&root).await.unwrap();
        let created: Value = call(
            Method::POST,
            "/integrations".into(),
            json!({"kind":"sabnzbd","name":"Downloader","base_url":format!("{provider_origin}/downloader"),"secret":"downloader-key","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let downloader = &created["id"].as_str().unwrap().to_owned();
        let library: &Value = &call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Movies","managed":true,"folders":[{"kind":"movie","path":root}]}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&state.db)
            .await
            .unwrap();
        let monitored = || async move {
            let request = Uuid::new_v4();
            sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,source_metadata) VALUES($1,$2,'movie','Priority Movie','monitoring',$3)")
                .bind(request)
                .bind(profile)
                .bind(json!({"provider":"tmdb","reference":{"entity":"movie","id":"12345","locale":"en-US"},"fields":{"title":"Priority Movie"},"external_ids":{"imdb:movie":{"entity":"movie","id":"tt0012345"}},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"}))
                .execute(&state.db)
                .await
                .unwrap();
            let saved = call(
                Method::PUT,
                format!("/requests/{request}/search-monitor"),
                json!({"generation":null,"policy":{"format":"video1080p"},"enabled":true,"interval_seconds":300,"automatic":{"downloader_id":downloader,"library_id":library["id"],"category":"movies"}}),
            )
            .await
            .unwrap();
            assert_eq!(saved.status(), 200);
            let saved: Value = saved.json().await.unwrap();
            assert!(saved.get("indexer_id").is_none());
            request
        };
        let search_again = |request: Uuid| async move {
            sqlx::query("UPDATE request_search_monitors SET next_search_at=now() WHERE request_id=$1")
                .bind(request)
                .execute(&state.db)
                .await
                .unwrap();
            run_kind(state, "release_search").await;
        };
        let finish = |request: Uuid| async move {
            sqlx::query("UPDATE request_search_monitors SET enabled=false WHERE request_id=$1")
                .bind(request)
                .execute(&state.db)
                .await
                .unwrap();
            sqlx::query("UPDATE jobs SET state='done'")
                .execute(&state.db)
                .await
                .unwrap();
        };

        provider.stock(&["first", "second"]);
        let request = monitored().await;
        run_kind(state, "release_search").await;
        assert_eq!(provider.searched(), ["first"]);
        assert_eq!(selected(state, request).await, [first]);
        assert_eq!(
            cursor(state, request).await,
            Cursor { indexer_id: None, last_error: None, soon: false }
        );
        finish(request).await;

        provider.stock(&["second"]);
        let request = monitored().await;
        run_kind(state, "release_search").await;
        assert_eq!(provider.searched(), ["first"]);
        assert!(selected(state, request).await.is_empty());
        assert_eq!(
            cursor(state, request).await,
            Cursor { indexer_id: Some(second), last_error: None, soon: true }
        );
        search_again(request).await;
        assert_eq!(provider.searched(), ["first", "second"]);
        assert_eq!(selected(state, request).await, [second]);
        assert_eq!(cursor(state, request).await.indexer_id, None);
        run_kind(state, "automatic_acquire").await;
        run_kind(state, "download_submit").await;
        assert_eq!(*provider.grabs.lock().unwrap(), ["second"]);
        assert_eq!(*provider.posts.lock().unwrap(), 1);
        finish(request).await;

        provider.stock(&[]);
        let request = monitored().await;
        run_kind(state, "release_search").await;
        search_again(request).await;
        assert_eq!(provider.searched(), ["first", "second"]);
        assert_eq!(
            cursor(state, request).await,
            Cursor { indexer_id: None, last_error: None, soon: false }
        );
        finish(request).await;

        assert_eq!(
            call(Method::PATCH, format!("/integrations/{first}"), json!({"enabled":false}))
                .await
                .unwrap()
                .status(),
            204
        );
        provider.stock(&["first", "second"]);
        let request = monitored().await;
        run_kind(state, "release_search").await;
        assert_eq!(provider.searched(), ["second"]);
        assert_eq!(selected(state, request).await, [second]);
        finish(request).await;

        assert_eq!(
            call(Method::PATCH, format!("/integrations/{second}"), json!({"enabled":false}))
                .await
                .unwrap()
                .status(),
            204
        );
        let request = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Unsearchable','monitoring')")
            .bind(request)
            .bind(profile)
            .execute(&state.db)
            .await
            .unwrap();
        let refused: Value = call(
            Method::PUT,
            format!("/requests/{request}/search-monitor"),
            json!({"generation":null,"policy":{},"enabled":true,"interval_seconds":300}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(refused["error"], "indexer_required");
    })
    .catch_unwind()
    .await;
    boundary.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
