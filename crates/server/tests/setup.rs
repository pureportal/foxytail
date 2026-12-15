#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput, identity_provider::SESSION_COOKIE, setup},
    config::Config,
};
use reqwest::{Client, Response};
use serde_json::{Value, json};
use uuid::Uuid;

const OWNER_EMAIL: &str = "owner@example.test";
const OWNER_PASSWORD: &str = "Quiet-river-lantern-42";

async fn with_server<F, Future>(test: F)
where
    F: FnOnce(AppState, String) -> Future,
    Future: std::future::Future<Output = ()>,
{
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    config.password_breach_check = false;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(test(state.clone(), origin))
        .catch_unwind()
        .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

async fn post(client: &Client, origin: &str, path: &str, body: Value) -> Response {
    client
        .post(format!("{origin}{path}"))
        .header("origin", origin)
        .json(&body)
        .send()
        .await
        .unwrap()
}

async fn setup_step(client: &Client, origin: &str, cookie: &str) -> Value {
    let config: Value = client
        .get(format!("{origin}/auth/config"))
        .header("cookie", cookie)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    config["setup"].clone()
}

fn session_cookie(response: &Response) -> String {
    response
        .headers()
        .get_all("set-cookie")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find(|value| value.starts_with(SESSION_COOKIE))
        .and_then(|value| value.split(';').next())
        .unwrap()
        .to_owned()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn owner_is_created_once_with_the_logged_setup_token_and_no_default_credentials() {
    with_server(|state, origin| async move {
        let client = Client::new();
        assert_eq!(setup_step(&client, &origin, "").await, Value::Null);
        let counts: (i64, i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM accounts),(SELECT count(*) FROM auth_passwords)")
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(counts, (0, 0, 0));
        let token = state.auth.issue_setup_token().await.unwrap().unwrap();
        assert_eq!(setup_step(&client, &origin, "").await, json!("owner"));
        let owner = json!({"token":token,"email":OWNER_EMAIL,"displayName":"Alex","password":OWNER_PASSWORD});
        let mut wrong = owner.clone();
        wrong["token"] = json!("x".repeat(43));
        assert_eq!(post(&client, &origin, "/auth/setup", wrong).await.status(), 400);
        let created = post(&client, &origin, "/auth/setup", owner.clone()).await;
        assert!(created.status().is_success());
        let cookie = session_cookie(&created);
        let me: Value = client.get(format!("{origin}/api/v1/auth/me")).header("cookie", &cookie).send().await.unwrap().json().await.unwrap();
        assert_eq!(me["admin"], true);
        assert_eq!(me["adult"], true);
        assert_eq!(me["profile_name"], "Alex");
        assert_eq!(me["settings_approved"], true);
        assert_eq!(setup_step(&client, &origin, "").await, Value::Null);
        assert_eq!(setup_step(&client, &origin, &cookie).await, json!("settings"));
        assert!(state.auth.issue_setup_token().await.unwrap().is_none());
        let settings = client.get(format!("{origin}/auth/settings")).header("cookie", &cookie).send().await.unwrap();
        assert_eq!(settings.status(), 200);
        let settings: Value = settings.json().await.unwrap();
        assert_eq!(settings["configured"], false);
        assert_eq!(settings["pureportalMode"], "instance");
        assert_eq!(client.get(format!("{origin}/auth/settings")).send().await.unwrap().status(), 401);
        let saved = client
            .put(format!("{origin}/auth/settings"))
            .header("origin", &origin)
            .header("cookie", &cookie)
            .json(&json!({"registration":"closed"}))
            .send()
            .await
            .unwrap();
        assert_eq!(saved.status(), 200);
        let saved: Value = saved.json().await.unwrap();
        assert_eq!(saved["registration"], "closed");
        assert_eq!(saved["configured"], true);
        assert_eq!(setup_step(&client, &origin, &cookie).await, Value::Null);
        assert_eq!(post(&client, &origin, "/auth/setup", owner).await.status(), 400);
        let signed_in = post(&client, &origin, "/auth/password/sign-in", json!({"email":OWNER_EMAIL,"password":OWNER_PASSWORD})).await;
        assert!(signed_in.status().is_success());
        let rejected = post(&client, &origin, "/auth/password/sign-in", json!({"email":OWNER_EMAIL,"password":"Wrong-river-lantern-42"})).await;
        assert!(rejected.status().is_client_error());
        let admins: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts WHERE admin")
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(admins, 1);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn operator_recovery_links_sign_a_migrated_account_in_once() {
    with_server(|state, origin| async move {
        let client = Client::new();
        auth::insert_account(
            &state,
            AccountInput {
                name: "Mia".into(),
                child: false,
                birth_year: None,
                rating_offset: 0,
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        assert!(
            setup::recovery_link(&state, "mia@example.test", Some("Noah"))
                .await
                .is_err()
        );
        assert!(
            setup::recovery_link(&state, "mia@example.test", None)
                .await
                .is_err()
        );
        let link: url::Url = setup::recovery_link(&state, "Mia@Example.test", Some("Mia"))
            .await
            .unwrap()
            .parse()
            .unwrap();
        let public = state.config.public_url.as_ref().unwrap();
        assert_eq!(link.origin(), public.origin());
        assert_eq!(link.path(), "/auth-action");
        let fragment: std::collections::HashMap<String, String> =
            url::form_urlencoded::parse(link.fragment().unwrap().as_bytes())
                .into_owned()
                .collect();
        assert_eq!(fragment["action"], "recover");
        let token = json!({"token":fragment["token"]});
        let recovered = post(&client, &origin, "/auth/setup/recover", token.clone()).await;
        assert!(recovered.status().is_success());
        let cookie = session_cookie(&recovered);
        let me: Value = client
            .get(format!("{origin}/api/v1/auth/me"))
            .header("cookie", &cookie)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(me["profile_name"], "Mia");
        let email: Option<String> = sqlx::query_scalar(
            "SELECT u.email FROM users u JOIN profiles p ON p.account_id=u.id WHERE p.name='Mia'",
        )
        .fetch_one(&state.db)
        .await
        .unwrap();
        assert_eq!(email.as_deref(), Some("mia@example.test"));
        assert!(
            post(&client, &origin, "/auth/setup/recover", token)
                .await
                .status()
                .is_client_error()
        );
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn concurrent_setup_attempts_create_exactly_one_owner() {
    with_server(|state, origin| async move {
        let client = Client::new();
        let token = state.auth.issue_setup_token().await.unwrap().unwrap();
        let first = post(&client, &origin, "/auth/setup", json!({"token":token,"email":"first@example.test","password":OWNER_PASSWORD}));
        let second = post(&client, &origin, "/auth/setup", json!({"token":token,"email":"second@example.test","password":OWNER_PASSWORD}));
        let (first, second) = tokio::join!(first, second);
        let successes = [first.status(), second.status()].iter().filter(|status| status.is_success()).count();
        assert_eq!(successes, 1);
        let counts: (i64, i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM accounts WHERE admin AND adult),(SELECT count(*) FROM profiles)")
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(counts, (1, 1, 1));
    })
    .await;
}
