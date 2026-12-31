use super::job_dispatch;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::Value;
use std::{future::IntoFuture, time::Duration};
use uuid::Uuid;

pub(crate) struct Harness {
    pub(crate) state: AppState,
    origin: String,
    token: String,
    pub(crate) profile: Uuid,
    pub(crate) directory: tempfile::TempDir,
    schema: String,
    server: tokio::task::JoinHandle<Result<(), std::io::Error>>,
}

impl Harness {
    pub(crate) async fn start(name: &str) -> Self {
        dotenvy::dotenv().ok();
        let mut config = Config::load().unwrap();
        config.schema = format!("{name}_{}", Uuid::new_v4().simple());
        let schema = config.schema.clone();
        let directory = tempfile::tempdir().unwrap();
        config.data_root = directory.path().into();
        config.library_roots = vec![directory.path().into()];
        config.local_http = true;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        config.public_url = Some(origin.parse().unwrap());
        let state = media_server::connect(config, true).await.unwrap();
        let server = tokio::spawn(
            axum::serve(listener, media_server::router(state.clone()).unwrap()).into_future(),
        );
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: "assistant-owner".into(),
                child: false,
                birth_year: None,
                rating_offset: 0,
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let token = auth::new_session(&state, account, profile, "Assistant live test", false)
            .await
            .unwrap()
            .0;
        sqlx::query("UPDATE sessions SET settings_until=now()+interval '1 hour'")
            .execute(&state.db)
            .await
            .unwrap();
        Self {
            state,
            origin,
            token,
            profile,
            directory,
            schema,
            server,
        }
    }

    pub(crate) async fn call(&self, method: Method, route: &str, body: Value) -> Response {
        let builder = Client::new()
            .request(method, format!("{}{route}", self.origin))
            .bearer_auth(&self.token)
            .timeout(Duration::from_secs(60));
        let builder = if body.is_null() {
            builder
        } else {
            builder.json(&body)
        };
        builder.send().await.unwrap()
    }

    pub(crate) async fn get(&self, route: &str) -> Value {
        let response = self.call(Method::GET, route, Value::Null).await;
        assert_eq!(response.status(), 200, "{route}");
        response.json().await.unwrap()
    }

    pub(crate) async fn post(&self, route: &str, body: Value) -> Value {
        self.send(Method::POST, route, body).await
    }

    pub(crate) async fn send(&self, method: Method, route: &str, body: Value) -> Value {
        let response = self.call(method, route, body).await;
        let status = response.status();
        let text = response.text().await.unwrap();
        assert!(status.is_success(), "{route}: {status} {text}");
        serde_json::from_str(&text).unwrap_or(Value::Null)
    }

    pub(crate) async fn run_kind(&self, kind: &str) -> bool {
        sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
            .bind(kind)
            .execute(&self.state.db)
            .await
            .unwrap();
        let queued: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM jobs WHERE kind=$1 AND state='queued')",
        )
        .bind(kind)
        .fetch_one(&self.state.db)
        .await
        .unwrap();
        queued && job_dispatch::run_next(&self.state).await.unwrap()
    }

    pub(crate) async fn runs(&self) -> Vec<Value> {
        self.get("/api/v1/ai/history").await["runs"]
            .as_array()
            .unwrap()
            .clone()
    }

    pub(crate) async fn finish(self, outcome: std::thread::Result<()>) {
        self.server.abort();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA {} CASCADE",
            self.schema
        )))
        .execute(&self.state.db)
        .await
        .unwrap();
        self.state.db.close().await;
        drop(self.directory);
        if let Err(panic) = outcome {
            std::panic::resume_unwind(panic);
        }
    }
}
