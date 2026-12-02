use crate::job_dispatch;

use super::{
    server,
    sessions::{SessionScope, seed_session},
};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
};
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    future::Future,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};
use tokio::sync::{Mutex, Notify, RwLock, Semaphore};
use uuid::Uuid;

#[derive(Clone, Copy)]
pub enum Mode {
    Normal,
    Reject,
    LostReply,
    Hold,
    Unconfirmed,
}

#[derive(Clone)]
pub struct Downloader {
    pub mode: Arc<RwLock<Mode>>,
    pub posts: Arc<AtomicUsize>,
    pub reads: Arc<AtomicUsize>,
    pub started: Arc<Notify>,
    pub resume: Arc<Semaphore>,
    secret: String,
    slots: Arc<Mutex<Vec<Value>>>,
}

async fn download(State(service): State<Downloader>, headers: HeaderMap, body: String) -> Response {
    if headers
        .get("content-type")
        .unwrap()
        .to_str()
        .unwrap()
        .starts_with("multipart/")
    {
        assert!(body.contains(&service.secret));
        let marker = body.find("foxytail-").unwrap() + 9;
        let acquisition = Uuid::parse_str(&body[marker..marker + 36]).unwrap();
        service.posts.fetch_add(1, Ordering::SeqCst);
        let mode = *service.mode.read().await;
        if matches!(mode, Mode::Reject) {
            return axum::Json(json!({"status":false,"error":"private-provider-path"}))
                .into_response();
        }
        if matches!(mode, Mode::Unconfirmed) {
            return StatusCode::BAD_GATEWAY.into_response();
        }
        let nzo = Uuid::new_v4().to_string();
        service.slots.lock().await.push(json!({"download_id":nzo,"name":format!("foxytail-{acquisition}"),"filename":format!("foxytail-{acquisition}"),"status":"Queued","percentage":"0"}));
        if matches!(mode, Mode::Hold) {
            service.started.notify_one();
            service.resume.acquire().await.unwrap().forget();
        }
        if matches!(mode, Mode::LostReply) {
            return (StatusCode::BAD_GATEWAY, "private-provider-path").into_response();
        }
        return axum::Json(json!({"status":true,"download_ids":[nzo]})).into_response();
    }
    service.reads.fetch_add(1, Ordering::SeqCst);
    let form: HashMap<String, String> = url::form_urlencoded::parse(body.as_bytes())
        .into_owned()
        .collect();
    assert_eq!(form["apikey"], service.secret);
    let collection = form["mode"].as_str();
    assert!(matches!(collection, "queue" | "history"));
    let slots = if collection == "queue" {
        service
            .slots
            .lock()
            .await
            .iter()
            .filter(|slot| {
                if let Some(search) = form.get("search") {
                    slot["name"].as_str() == Some(search.as_str())
                } else if let Some(ids) = form.get("download_ids") {
                    ids.split(',')
                        .any(|id| slot["download_id"].as_str() == Some(id))
                } else {
                    true
                }
            })
            .cloned()
            .collect::<Vec<_>>()
    } else {
        Vec::new()
    };
    axum::Json(json!({collection:{"slots":slots}})).into_response()
}

#[derive(Clone)]
pub struct Fixture {
    pub state: AppState,
    pub origin: String,
    pub client: Client,
    pub token: String,
    pub identity: SessionScope,
    pub other: String,
    pub viewer: String,
    pub other_profile: Uuid,
    pub integration: Uuid,
    pub library: Uuid,
    pub service: Downloader,
}

impl Fixture {
    pub async fn call(
        &self,
        method: Method,
        path: &str,
        body: Value,
        token: &str,
    ) -> reqwest::Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    pub async fn request(&self, protected: bool) -> Uuid {
        let response=self.call(Method::POST,"/api/v1/requests",json!({"kind":if protected{"adult"}else{"music"},"title":format!("Submission {}",Uuid::new_v4()),"protected":protected}),&self.token).await;
        assert_eq!(response.status(), 200);
        let value: Value = response.json().await.unwrap();
        value["id"].as_str().unwrap().parse().unwrap()
    }
    pub async fn start(&self, request: Uuid) -> Uuid {
        let response=self.call(Method::POST,&format!("/api/v1/integrations/{}/action",self.integration),json!({"action":"submit","request_id":request,"nzb":include_str!("../fixtures/valid.nzb"),"category":"fixture"}),&self.token).await;
        assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
        let value: Value = response.json().await.unwrap();
        assert!(value["download_id"].is_null());
        value["acquisition_id"].as_str().unwrap().parse().unwrap()
    }
    pub async fn inspect(&self, id: Uuid) -> Value {
        let response = self
            .call(
                Method::GET,
                &format!("/api/v1/acquisitions/{id}/submission"),
                Value::Null,
                &self.token,
            )
            .await;
        assert_eq!(response.status(), 200);
        response.json().await.unwrap()
    }
    pub async fn select_job(&self, key: &str) {
        sqlx::query("UPDATE jobs SET state='done' WHERE idempotency_key<>$1 AND state='queued'")
            .bind(key)
            .execute(&self.state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE jobs SET available_at=now() WHERE idempotency_key=$1")
            .bind(key)
            .execute(&self.state.db)
            .await
            .unwrap();
    }
    pub async fn dispatch(&self, id: Uuid) {
        self.select_job(&format!("download_submit:{id}")).await;
        let _ = job_dispatch::run_next(&self.state).await.unwrap();
    }
    pub fn posts(&self) -> usize {
        self.service.posts.load(Ordering::SeqCst)
    }
}

pub async fn run_case<F, Fut>(test: F)
where
    F: FnOnce(Fixture) -> Fut,
    Fut: Future<Output = ()>,
{
    run_case_at_version(None, test).await;
}

pub async fn run_case_at_version<F, Fut>(version: Option<i64>, test: F)
where
    F: FnOnce(Fixture) -> Fut,
    Fut: Future<Output = ()>,
{
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("submissions_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    if let Some(version) = version {
        let prior_schema = schema.clone();
        let prior = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .after_connect(move |connection, _| {
                let schema = prior_schema.clone();
                Box::pin(async move {
                    sqlx::query("SELECT set_config('search_path',$1,false)")
                        .bind(format!("{schema},public"))
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect_with(config.database.clone())
            .await
            .unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
            .execute(&prior)
            .await
            .unwrap();
        let mut migrations = sqlx::migrate!("./migrations");
        migrations.migrations = std::borrow::Cow::Owned(
            migrations
                .migrations
                .iter()
                .filter(|migration| migration.version <= version)
                .cloned()
                .collect(),
        );
        migrations.run(&prior).await.unwrap();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)")
            .bind(Uuid::new_v4())
            .execute(&prior)
            .await
            .unwrap();
        prior.close().await;
    }
    let state = media_server::connect(config, version.is_none())
        .await
        .unwrap();
    for (name, admin) in [("admin", true), ("other", true), ("viewer", false)] {
        auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: name.into(),
                password: "Submission fixture password".into(),
                admin,
                adult: true,
            },
        )
        .await
        .unwrap();
    }
    let mut sessions = Vec::new();
    for name in ["admin", "other", "viewer"] {
        let (account,profile):(Uuid,Uuid)=sqlx::query_as("SELECT a.id,p.id FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.username=$1").bind(name).fetch_one(&state.db).await.unwrap();
        sessions.push(seed_session(&state.db, account, profile, "Submission fixture").await);
    }
    let (token, identity) = sessions.remove(0);
    let (other, other_identity) = sessions.remove(0);
    let (viewer, _) = sessions.remove(0);
    sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '10 minutes'")
        .execute(&state.db)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let service = Downloader {
        mode: Arc::new(RwLock::new(Mode::Normal)),
        posts: Arc::new(AtomicUsize::new(0)),
        reads: Arc::new(AtomicUsize::new(0)),
        started: Arc::new(Notify::new()),
        resume: Arc::new(Semaphore::new(0)),
        secret: Uuid::new_v4().to_string(),
        slots: Arc::new(Mutex::new(Vec::new())),
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let downloader_origin = format!("http://{}", listener.local_addr().unwrap());
    let app = axum::Router::new()
        .route("/api", post(download))
        .with_state(service.clone());
    let provider = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let client = Client::new();
    let incoming = root.path().join("incoming");
    tokio::fs::create_dir_all(&incoming).await.unwrap();
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Submission fixture',$2,$3,$4)")
        .bind(integration).bind(downloader_origin).bind(security::encrypt(&service.secret,&state.config.master_key).unwrap())
        .bind(json!({"download_path":{"remote_root":"/downloads","local_root":incoming}})).execute(&state.db).await.unwrap();
    let mut libraries = Vec::new();
    for protected in [false, true] {
        let folder = root.path().join(if protected { "adult" } else { "music" });
        tokio::fs::create_dir_all(&folder).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,protected) VALUES($1,'Submission library',$4) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$2,$3,(CASE $2 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$3 FROM library")
            .bind(library).bind(if protected {"adult"} else {"music"}).bind(folder.to_str().unwrap()).bind(protected).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
            .bind(library)
            .bind(identity.profile_id)
            .execute(&state.db)
            .await
            .unwrap();
        libraries.push(library);
    }
    sqlx::query("UPDATE jobs SET state='done'")
        .execute(&state.db)
        .await
        .unwrap();
    let fixture = Fixture {
        state: state.clone(),
        origin,
        client,
        token,
        identity,
        other,
        viewer,
        other_profile: other_identity.profile_id,
        integration,
        library: libraries[0],
        service: service.clone(),
    };
    let outcome = std::panic::AssertUnwindSafe(test(fixture))
        .catch_unwind()
        .await;
    service.resume.add_permits(100);
    provider.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
