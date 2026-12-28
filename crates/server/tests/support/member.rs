#![allow(dead_code)]
use media_server::{
    AppState,
    auth::{self, AccountInput},
};
use reqwest::{Client, Method};
use serde_json::Value;
use uuid::Uuid;

pub(crate) struct Member {
    pub(crate) profile: Uuid,
    pub(crate) session: Uuid,
    client: Client,
    origin: String,
    token: String,
}

impl Member {
    pub(crate) async fn join(state: &AppState, origin: &str, name: &str, admin: bool) -> Self {
        let account = auth::insert_account(
            state,
            AccountInput {
                name: name.into(),
                child: false,
                birth_year: None,
                rating_offset: 0,
                admin,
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
        let (token, identity) = auth::new_session(state, account, profile, name, !admin)
            .await
            .unwrap();
        Self {
            profile,
            session: identity.session_id,
            client: Client::new(),
            origin: origin.to_owned(),
            token,
        }
    }

    pub(crate) async fn call(&self, method: Method, path: &str, body: Value) -> (u16, Value) {
        let mut request = self
            .client
            .request(method, format!("{}/api/v1{path}", self.origin))
            .bearer_auth(&self.token);
        if !body.is_null() {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        let status = response.status().as_u16();
        let text = response.text().await.unwrap();
        (status, serde_json::from_str(&text).unwrap_or(Value::Null))
    }

    pub(crate) async fn expect(
        &self,
        method: Method,
        path: &str,
        body: Value,
        status: u16,
    ) -> Value {
        let (answered, value) = self.call(method.clone(), path, body).await;
        assert_eq!(answered, status, "{method} {path}: {value}");
        value
    }

    pub(crate) async fn get(&self, path: &str) -> Value {
        self.expect(Method::GET, path, Value::Null, 200).await
    }

    pub(crate) async fn listed(&self, path: &str, field: &str) -> Vec<String> {
        self.get(path).await["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry[field].as_str().unwrap_or_default().to_owned())
            .collect()
    }
}
