use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

pub struct Fixture {
    pub state: AppState,
    pub root: tempfile::TempDir,
    pub owner: String,
    pub viewer: String,
    pub viewer_profile: Uuid,
    pub password: String,
    pub origin: String,
    schema: String,
    server: tokio::task::JoinHandle<std::io::Result<()>>,
    http: Client,
}

impl Fixture {
    pub async fn new() -> Self {
        dotenvy::dotenv().ok();
        let mut config = Config::load().unwrap();
        config.schema = format!("test_{}", Uuid::new_v4().simple());
        let schema = config.schema.clone();
        let root = tempfile::tempdir().unwrap();
        config.data_root = root.path().into();
        config.local_http = true;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        config.public_url = Some(origin.parse().unwrap());
        let state = media_server::connect(config, true).await.unwrap();
        let server =
            tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
        let password = Uuid::new_v4().simple().to_string();
        let mut sessions = Vec::new();
        for (name, admin) in [("entity-owner", true), ("entity-viewer", false)] {
            let account = auth::insert_account(
                &state,
                AccountInput {
                    name: None,
                    child: false,
                    birth_year: None,
                    rating_offset: 0,
                    username: name.into(),
                    password: password.clone(),
                    admin,
                    adult: admin,
                },
            )
            .await
            .unwrap();
            let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
                .bind(account)
                .fetch_one(&state.db)
                .await
                .unwrap();
            sessions.push(
                auth::new_session(&state, account, profile, "Artwork entities", false)
                    .await
                    .unwrap(),
            );
        }
        Self {
            state,
            root,
            owner: sessions[0].0.clone(),
            viewer: sessions[1].0.clone(),
            viewer_profile: sessions[1].1.profile_id,
            password,
            origin,
            schema,
            server,
            http: Client::new(),
        }
    }

    pub async fn request(&self, token: &str, method: Method, route: &str, body: Value) -> Response {
        self.http
            .request(method, format!("{}{route}", self.origin))
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }

    pub async fn api(&self, method: Method, route: &str, body: Value) -> Value {
        let response = self.request(&self.owner, method, route, body).await;
        assert_eq!(response.status(), 200, "{route}");
        response.json().await.unwrap()
    }

    pub async fn library(&self, root: &Path, kind: &str) -> Uuid {
        self.api(
            Method::POST,
            "/api/v1/libraries",
            json!({"name":kind,"folders":[{"kind":kind,"path":root}]}),
        )
        .await["id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap()
    }

    pub async fn image(&self, path: &Path, color: &str) {
        assert!(
            tokio::process::Command::new(&self.state.config.ffmpeg)
                .kill_on_drop(true)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i"
                ])
                .arg(format!("color=c={color}:s=768x1152"))
                .args(["-frames:v", "1", "-threads", "2"])
                .arg(path)
                .status()
                .await
                .unwrap()
                .success()
        );
    }

    pub async fn video(&self, path: &Path) {
        assert!(
            tokio::process::Command::new(&self.state.config.ffmpeg)
                .kill_on_drop(true)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=size=160x90:rate=24:duration=1",
                    "-c:v",
                    "libx264",
                    "-threads",
                    "2"
                ])
                .arg(path)
                .status()
                .await
                .unwrap()
                .success()
        );
    }

    pub async fn audio(&self, path: &Path, album: &str, pictures: Option<(&Path, &Path)>) {
        let mut command = tokio::process::Command::new(&self.state.config.ffmpeg);
        command.kill_on_drop(true).args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=1",
        ]);
        if let Some((back, front)) = pictures {
            command.arg("-i").arg(back).arg("-i").arg(front).args([
                "-map",
                "0:a",
                "-map",
                "1:v",
                "-map",
                "2:v",
                "-c:a",
                "libmp3lame",
                "-c:v",
                "copy",
                "-disposition:v:0",
                "attached_pic",
                "-disposition:v:1",
                "attached_pic",
                "-metadata:s:v:0",
                "comment=Cover (back)",
                "-metadata:s:v:1",
                "comment=Cover (front)",
                "-id3v2_version",
                "3",
            ]);
        } else {
            command.args(["-c:a", "flac"]);
        }
        command
            .args([
                "-metadata",
                "artist=East Wind",
                "-metadata",
                "album_artist=East Wind",
                "-metadata",
                "track=1",
                "-metadata",
            ])
            .arg(format!("album={album}"));
        assert!(command.arg(path).status().await.unwrap().success());
    }

    pub async fn finish(self) {
        self.server.abort();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA {} CASCADE",
            self.schema
        )))
        .execute(&self.state.db)
        .await
        .unwrap();
        self.state.db.close().await;
    }
}
