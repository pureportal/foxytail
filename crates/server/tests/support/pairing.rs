#[path = "browser.rs"]
pub(super) mod browser;
#[path = "server.rs"]
mod server;

use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{any::Any, time::Duration};
use uuid::Uuid;

pub(super) struct Fixture {
    pub(super) state: AppState,
    pub(super) origin: String,
    task: server::ApiTask,
    pub(super) client: Client,
    schema: String,
    _directory: tempfile::TempDir,
}

#[derive(Clone)]
pub(super) struct Actor {
    pub(super) account: Uuid,
    pub(super) profile: Uuid,
    pub(super) session: Uuid,
    pub(super) token: String,
    pub(super) browser: browser::Browser,
}

impl Fixture {
    pub(super) async fn new() -> Self {
        Self::configured(|_| {}).await
    }

    pub(super) async fn configured(adjust: impl FnOnce(&mut Config)) -> Self {
        dotenvy::dotenv().ok();
        let directory = tempfile::tempdir().unwrap();
        let mut config = Config::load().unwrap();
        config.schema = format!("test_{}", Uuid::new_v4().simple());
        config.data_root = directory.path().into();
        config.local_http = true;
        adjust(&mut config);
        let schema = config.schema.clone();
        let state = media_server::connect(config, true).await.unwrap();
        let (state, origin, task) = server::serve(state).await;
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap();
        Self {
            state,
            origin,
            task,
            client,
            schema,
            _directory: directory,
        }
    }

    pub(super) async fn actor(&self, username: &str, admin: bool, adult: bool) -> Actor {
        let account = auth::insert_account(
            &self.state,
            AccountInput {
                name: username.into(),
                child: false,
                birth_year: None,
                rating_offset: 0,
                admin,
                adult,
            },
        )
        .await
        .unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&self.state.db)
            .await
            .unwrap();
        let (token, identity) =
            auth::new_session(&self.state, account, profile, "Invitation browser", false)
                .await
                .unwrap();
        Actor {
            account,
            profile,
            session: identity.session_id,
            token,
            browser: browser::sign_in(&self.state, account).await,
        }
    }

    pub(super) async fn request(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Value,
    ) -> Response {
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.origin));
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        if !body.is_null() {
            request = request.json(&body);
        }
        request.send().await.unwrap()
    }

    pub(super) async fn finish(self, outcome: Result<(), Box<dyn Any + Send>>) {
        drop(self.task);
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA {} CASCADE",
            self.schema
        )))
        .execute(&self.state.db)
        .await
        .unwrap();
        self.state.db.close().await;
        if let Err(error) = outcome {
            std::panic::resume_unwind(error);
        }
    }

    pub(super) async fn invite(&self, owner: &Actor) -> Value {
        response_json(
            self.browser_request(
                Method::POST,
                "/api/v1/device-invitations",
                owner,
                Value::Null,
            )
            .await,
            201,
        )
        .await
    }

    pub(super) async fn claim(&self, invitation: &Value) -> Response {
        let uri: url::Url = invitation["invitationUri"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        let values: std::collections::HashMap<_, _> =
            url::form_urlencoded::parse(uri.fragment().unwrap().as_bytes())
                .into_owned()
                .collect();
        self.request(Method::POST, "/api/v1/device-invitations/claim", None, json!({"clientId":"foxytail-tv","serverId":values["server_id"],"invitationCode":values["invitation"],"deviceName":"Invitation device"})).await
    }

    pub(super) async fn browser_request(
        &self,
        method: Method,
        path: &str,
        actor: &Actor,
        body: Value,
    ) -> Response {
        let mut request = actor.browser.sign(
            self.client
                .request(method, format!("{}{path}", self.origin)),
        );
        if !body.is_null() {
            request = request.json(&body);
        }
        request.send().await.unwrap()
    }

    pub(super) async fn approve(&self, owner: &Actor, challenge: &Value) -> Response {
        self.browser_request(
            Method::POST,
            "/api/v1/device-pairings/approve",
            owner,
            json!({"userCode":challenge["userCode"]}),
        )
        .await
    }

    pub(super) async fn poll(&self, challenge: &Value) -> Response {
        self.client
            .post(format!("{}/oauth/token", self.origin))
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("client_id", "foxytail-tv"),
                ("device_code", challenge["deviceCode"].as_str().unwrap()),
            ])
            .send()
            .await
            .unwrap()
    }
}

pub(super) async fn response_json(response: Response, status: u16) -> Value {
    let actual = response.status();
    let text = response.text().await.unwrap();
    assert_eq!(actual, status, "{text}");
    serde_json::from_str(&text).unwrap_or(Value::Null)
}
