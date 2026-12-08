#[allow(dead_code)]
#[path = "licence.rs"]
mod licence;

pub(crate) use crate::server::serve;
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{future::Future, path::PathBuf};
use uuid::Uuid;

pub(crate) struct Fixture {
    pub(crate) state: AppState,
    pub(crate) origin: String,
    pub(crate) client: Client,
    pub(crate) token: String,
    pub(crate) second: String,
    pub(crate) library: Uuid,
    pub(crate) item: Uuid,
    pub(crate) movie: PathBuf,
    pub(crate) root: tempfile::TempDir,
}

impl Fixture {
    pub(crate) async fn call(
        &self,
        method: Method,
        route: &str,
        body: Value,
        token: &str,
    ) -> Response {
        self.client
            .request(method, format!("{}{route}", self.origin))
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    pub(crate) async fn create(&self, mut body: Value, token: &str) -> Value {
        body["item_id"] = json!(self.item);
        let response = self
            .call(Method::POST, "/api/v1/playback/sessions", body, token)
            .await;
        assert_eq!(response.status(), 200, "{}", response.text().await.unwrap());
        response.json().await.unwrap()
    }
    pub(crate) async fn artifact(&self, session: &Value) -> (Uuid, Uuid, i64, i64) {
        sqlx::query_as("SELECT a.id,a.generation,a.budget_bytes,a.bytes FROM playback_artifacts a JOIN playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1").bind(session["session_id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&self.state.db).await.unwrap()
    }
    pub(crate) fn directory(&self, artifact: (Uuid, Uuid, i64, i64)) -> PathBuf {
        self.root
            .path()
            .join("cache")
            .join(self.state.server_id.to_string())
            .join(artifact.0.to_string())
            .join(artifact.1.to_string())
    }
}

pub(crate) fn remux() -> Value {
    json!({"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"]}})
}
pub(crate) fn encoded(width: u64, height: u64) -> Value {
    json!({"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"],"max_width":width,"max_height":height}})
}

pub(crate) async fn run_case<F, Fut>(case: F)
where
    F: FnOnce(Fixture) -> Fut,
    Fut: Future<Output = ()>,
{
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.local_http = true;
    config.cpu_transcode = true;
    let schema = config.schema.clone();
    let mut state = media_server::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let account = auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "cache-owner".into(),
            password: Uuid::new_v4().simple().to_string(),
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "First viewer", false)
        .await
        .unwrap();
    let (second, _) = auth::new_session(&state, account, profile, "Second viewer", false)
        .await
        .unwrap();
    let (state, origin, server) = serve(state).await;
    let database = state.db.clone();
    let outcome = std::panic::AssertUnwindSafe(async {
        let movies = root.path().join("movies");
        tokio::fs::create_dir(&movies).await.unwrap();
        let movie = movies.join("Cache.mkv");
        assert!(
            tokio::process::Command::new(&state.config.ffmpeg)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=size=320x180:rate=24:duration=3",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=duration=3",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "ultrafast",
                    "-c:a",
                    "aac"
                ])
                .arg(&movie)
                .status()
                .await
                .unwrap()
                .success()
        );
        let library = Uuid::new_v4();
        sqlx::query(
            "WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Cache movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library",
        )
        .bind(library)
        .bind(movies.to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        let item = sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1")
            .bind(library)
            .fetch_one(&state.db)
            .await
            .unwrap();
        case(Fixture {
            state,
            origin,
            client: Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .unwrap(),
            token,
            second,
            library,
            item,
            movie,
            root,
        })
        .await;
    })
    .catch_unwind()
    .await;
    drop(server);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&database)
        .await
        .unwrap();
    database.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
