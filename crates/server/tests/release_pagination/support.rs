use crate::job_dispatch;

use axum::{
    extract::{Query, State},
    http::header,
    routing::get,
};
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    future::{Future, IntoFuture},
    sync::Arc,
    time::Duration,
};
use tokio::sync::{Mutex, Notify, RwLock};
use uuid::Uuid;

#[derive(Clone, Default)]
pub struct Provider {
    pub mode: Arc<RwLock<String>>,
    pub offsets: Arc<Mutex<Vec<u32>>>,
    pub entered: Arc<Notify>,
    pub resume: Arc<Notify>,
}

async fn indexer(
    State(provider): State<Provider>,
    Query(query): Query<HashMap<String, String>>,
) -> ([(axum::http::HeaderName, &'static str); 1], String) {
    assert_eq!(query["apikey"], "pagination-secret");
    let body = if query["t"] == "caps" {
        "<caps><limits max='100' default='50'/><searching><music-search available='yes' supportedParams='album'/></searching><categories><category id='3000' name='Audio'/></categories></caps>".to_owned()
    } else {
        assert_eq!(query["t"], "music");
        assert_eq!(query["album"], "Paged album");
        assert_eq!(query["limit"], "100");
        let offset: u32 = query["offset"].parse().unwrap();
        provider.offsets.lock().await.push(offset);
        let mode = provider.mode.read().await.clone();
        if mode == "paused" && offset > 0 {
            provider.entered.notify_one();
            provider.resume.notified().await;
        }
        let rows=(offset..(offset+100).min(607)).map(|number|{
            let format=if number%3==2 {"MP3"}else{"FLAC"};
            let locked=if number%3==1 {"<n:attr name='password' value='1'/>"}else{""};
            format!("<item><title>Paged.Album.{format}-{number:04}</title><guid>release-{number}</guid><n:attr name='size' value='1024'/><n:attr name='category' value='3000'/>{locked}</item>")
        }).collect::<String>();
        let reported = if mode == "wrong-offset" { 0 } else { offset };
        format!(
            "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='{reported}' total='607'/>{rows}</channel></rss>"
        )
    };
    ([(header::CONTENT_TYPE, "application/xml")], body)
}

pub struct Fixture {
    pub state: AppState,
    pub origin: String,
    pub client: Client,
    pub token: String,
    pub second: String,
    pub profile: Uuid,
    pub request: Uuid,
    pub indexer: Uuid,
    pub provider: Provider,
}
impl Fixture {
    pub async fn call(&self, method: Method, path: &str, body: Value) -> Response {
        self.client
            .request(method, format!("{}/api/v1{path}", self.origin))
            .bearer_auth(&self.token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    pub async fn search(&self) -> Value {
        self.operation(
            self.call(
                Method::POST,
                &format!("/requests/{}/release-search", self.request),
                json!({"indexer_id":self.indexer,"policy":{"format":"flac"}}),
            )
            .await,
        )
        .await
    }
    pub async fn next(&self, search: &str, offset: u32) -> Response {
        self.call(
            Method::POST,
            &format!("/requests/{}/release-search/{search}/next", self.request),
            json!({"offset":offset}),
        )
        .await
    }
    pub async fn operation(&self, response: Response) -> Value {
        assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
        let started: Value = response.json().await.unwrap();
        self.work(started["id"].as_str().unwrap()).await;
        self.call(
            Method::GET,
            &format!("/provider-operations/{}", started["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .json()
        .await
        .unwrap()
    }
    pub async fn work(&self, id: &str) {
        sqlx::query("UPDATE jobs SET available_at=CASE WHEN payload->>'operation_id'=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").bind(id).execute(&self.state.db).await.unwrap();
        assert!(job_dispatch::run_next(&self.state).await.unwrap());
    }
    pub async fn page(&self, query: &str) -> Value {
        let response = self
            .call(
                Method::GET,
                &format!("/requests/{}/releases{query}", self.request),
                Value::Null,
            )
            .await;
        assert_eq!(response.status(), 200, "{}", response.text().await.unwrap());
        response.json().await.unwrap()
    }
}

pub async fn run<F, Fut>(case: F)
where
    F: FnOnce(Fixture) -> Fut,
    Fut: Future<Output = ()>,
{
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("release_pages_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, server) = crate::server::serve(state).await;
    let account = auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "pagination-admin".into(),
            password: "Pagination test password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let token = auth::new_session(&state, account, profile, "Pagination", false)
        .await
        .unwrap()
        .0;
    let second = auth::new_session(&state, account, profile, "Other session", false)
        .await
        .unwrap()
        .0;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let provider = Provider::default();
    let service = axum::Router::new()
        .route("/api", get(indexer))
        .with_state(provider.clone());
    let url = format!("http://{}", listener.local_addr().unwrap());
    let provider_task = tokio::spawn(axum::serve(listener, service).into_future());
    let indexer = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,priority) VALUES($1,'newznab','Paged indexer',$2,$3,1)").bind(indexer).bind(url).bind(media_server::security::encrypt("pagination-secret",&state.config.master_key).unwrap()).execute(&state.db).await.unwrap();
    let request = Uuid::new_v4();
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Paged album','monitoring')").bind(request).bind(profile).execute(&state.db).await.unwrap();
    let fixture = Fixture {
        state: state.clone(),
        origin,
        client: Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap(),
        token,
        second,
        profile,
        request,
        indexer,
        provider,
    };
    let outcome = std::panic::AssertUnwindSafe(case(fixture))
        .catch_unwind()
        .await;
    drop(server);
    provider_task.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DROP SCHEMA {} CASCADE",
        state.config.schema
    )))
    .execute(&state.db)
    .await
    .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
