#![allow(dead_code)]
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use media_server::{AppState, auth, auth::identity_provider::SESSION_COOKIE, security};
use rand::RngCore;
use reqwest::{RequestBuilder, header};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Clone)]
pub struct Browser {
    pub cookie: String,
    pub csrf: String,
    pub session_id: Uuid,
}

impl Browser {
    pub fn sign(&self, request: RequestBuilder) -> RequestBuilder {
        request
            .header(header::COOKIE, &self.cookie)
            .header("x-csrf-token", &self.csrf)
    }
}

pub async fn sign_in(state: &AppState, account: Uuid) -> Browser {
    sign_in_minutes_ago(state, account, 0).await
}

pub async fn sign_in_minutes_ago(state: &AppState, account: Uuid, minutes: i32) -> Browser {
    let mut secret = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut secret);
    let token = URL_SAFE_NO_PAD.encode(secret);
    sqlx::query("INSERT INTO auth_sessions(id_hash,user_id,idle_expires_at,expires_at,auth_time,amr,acr) VALUES($1,$2,now()+interval '30 days',now()+interval '90 days',now()-make_interval(mins=>$3),ARRAY['pwd'],$4)")
        .bind(URL_SAFE_NO_PAD.encode(Sha256::digest(token.as_bytes())))
        .bind(account)
        .bind(minutes)
        .bind(pureportal_auth::ACR_SINGLE)
        .execute(&state.db)
        .await
        .unwrap();
    let cookie = format!("{SESSION_COOKIE}={token}");
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(header::COOKIE, cookie.parse().unwrap());
    let identity = auth::authenticate(state, &headers).await.unwrap();
    Browser {
        cookie,
        csrf: identity.csrf,
        session_id: identity.session_id,
    }
}

pub async fn login(state: &AppState, name: &str) -> reqwest::Response {
    let account: Uuid = sqlx::query_scalar("SELECT account_id FROM profiles WHERE name=$1")
        .bind(name)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let browser = sign_in(state, account).await;
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(header::COOKIE, browser.cookie.parse().unwrap());
    let identity = auth::authenticate(state, &headers).await.unwrap();
    axum::http::Response::builder()
        .header(header::SET_COOKIE, format!("{}; Path=/", browser.cookie))
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::to_string(&identity).unwrap())
        .unwrap()
        .into()
}

pub async fn for_bearer(state: &AppState, token: &str) -> Browser {
    let account: Uuid = sqlx::query_scalar("SELECT account_id FROM sessions WHERE token_hash=$1")
        .bind(security::digest(token))
        .fetch_one(&state.db)
        .await
        .unwrap();
    sign_in(state, account).await
}
