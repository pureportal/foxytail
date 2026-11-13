use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    integrations::Integration,
    security,
};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn call(
    state: &media_server::AppState,
    token: &str,
    method: &str,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let response = media_server::router(state.clone())
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    (
        status,
        if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        },
    )
}

fn assert_no_credentials(value: &Value, credential: &str, ciphertext: &str) {
    let response = value.to_string();
    assert!(!response.contains(credential));
    assert!(!response.contains(ciphertext));
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn bundled_tmdb_is_registered_once_and_preserves_credentials_and_enabled_state() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.local_http = true;
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let state = media_server::connect(config.clone(), true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let provider_id = Uuid::from_u128(0x18d277f9_f095_4ca3_a92e_deca44446e19);
        let snapshot_query = "SELECT id,kind,base_url,encrypted_secret,options FROM integrations";
        let integrations: Vec<Integration> = sqlx::query_as(snapshot_query)
            .fetch_all(&state.db)
            .await
            .unwrap();
        assert_eq!(integrations.len(), 1);
        let integration = &integrations[0];
        assert_eq!(integration.id, provider_id);
        assert_eq!(integration.kind, "tmdb");
        assert_eq!(integration.base_url, "https://api.themoviedb.org");
        assert_eq!(integration.options, json!({"cache_ttl_seconds":86400}));
        let (name, enabled): (String, bool) =
            sqlx::query_as("SELECT name,enabled FROM integrations WHERE id=$1")
                .bind(provider_id)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(name, "TMDB");
        assert!(enabled);
        let credential =
            security::decrypt(&integration.encrypted_secret, &state.config.master_key).unwrap();
        assert!(!credential.is_empty());
        assert!(!integration.encrypted_secret.is_empty());
        let ciphertext = integration.encrypted_secret.clone();

        let reconnected = media_server::connect(config.clone(), false).await.unwrap();
        let integrations: Vec<Integration> = sqlx::query_as(snapshot_query)
            .fetch_all(&reconnected.db)
            .await
            .unwrap();
        assert_eq!(integrations.len(), 1);
        assert_eq!(integrations[0].id, provider_id);
        assert!(integrations[0].encrypted_secret == ciphertext);

        let account = auth::insert_account(
            &reconnected,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "bundled-provider-admin".into(),
                password: Uuid::new_v4().to_string(),
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&reconnected.db)
            .await
            .unwrap();
        let token = auth::new_session(
            &reconnected,
            account,
            profile,
            "Bundled provider test",
            false,
        )
        .await
        .unwrap()
        .0;
        for path in [
            "/api/v1/integrations",
            "/api/v1/metadata/search/providers",
            "/api/v1/metadata/credits",
        ] {
            let (status, response) = call(&reconnected, &token, "GET", path, Value::Null).await;
            assert_eq!(status, StatusCode::OK);
            assert_no_credentials(&response, &credential, &ciphertext);
            let entries = response.as_array().unwrap();
            assert_eq!(entries.len(), 1);
            if path == "/api/v1/metadata/credits" {
                assert_eq!(entries[0]["provider"], "tmdb");
            } else {
                assert!(entries[0].to_string().contains(&provider_id.to_string()));
            }
            if path == "/api/v1/integrations" {
                assert_eq!(entries[0]["name"], "TMDB");
                assert_eq!(entries[0]["kind"], "tmdb");
                assert_eq!(entries[0]["enabled"], true);
            }
        }

        let integration_path = format!("/api/v1/integrations/{provider_id}");
        let (status, response) = call(
            &reconnected,
            &token,
            "PATCH",
            &integration_path,
            json!({"enabled":false}),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        assert_no_credentials(&response, &credential, &ciphertext);
        reconnected.db.close().await;

        let disabled = media_server::connect(config.clone(), false).await.unwrap();
        let integrations: Vec<Integration> = sqlx::query_as(snapshot_query)
            .fetch_all(&disabled.db)
            .await
            .unwrap();
        assert_eq!(integrations.len(), 1);
        assert_eq!(integrations[0].id, provider_id);
        assert!(integrations[0].encrypted_secret == ciphertext);
        let enabled: bool = sqlx::query_scalar("SELECT enabled FROM integrations WHERE id=$1")
            .bind(provider_id)
            .fetch_one(&disabled.db)
            .await
            .unwrap();
        assert!(!enabled);
        let (status, response) = call(
            &disabled,
            &token,
            "GET",
            "/api/v1/integrations",
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_no_credentials(&response, &credential, &ciphertext);
        let entries = response.as_array().unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0]["id"], provider_id.to_string());
        assert_eq!(entries[0]["enabled"], false);
        let (status, response) = call(
            &disabled,
            &token,
            "GET",
            "/api/v1/metadata/search/providers",
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_no_credentials(&response, &credential, &ciphertext);
        assert!(response.as_array().unwrap().is_empty());

        let (status, response) = call(
            &disabled,
            &token,
            "PATCH",
            &integration_path,
            json!({"enabled":true}),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        assert_no_credentials(&response, &credential, &ciphertext);
        let enabled: bool = sqlx::query_scalar("SELECT enabled FROM integrations WHERE id=$1")
            .bind(provider_id)
            .fetch_one(&disabled.db)
            .await
            .unwrap();
        assert!(enabled);
        let integrations: Vec<Integration> = sqlx::query_as(snapshot_query)
            .fetch_all(&disabled.db)
            .await
            .unwrap();
        assert_eq!(integrations.len(), 1);
        assert_eq!(integrations[0].id, provider_id);
        assert!(integrations[0].encrypted_secret == ciphertext);
        let (status, response) = call(
            &disabled,
            &token,
            "GET",
            "/api/v1/metadata/search/providers",
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_no_credentials(&response, &credential, &ciphertext);
        let entries = response.as_array().unwrap();
        assert_eq!(entries.len(), 1);
        assert!(entries[0].to_string().contains(&provider_id.to_string()));
        disabled.db.close().await;
    })
    .catch_unwind()
    .await;
    let cleanup = sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await;
    state.db.close().await;
    cleanup.unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
