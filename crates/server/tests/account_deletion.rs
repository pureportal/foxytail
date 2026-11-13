#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, StatusCode};
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

async fn account(state: &media_server::AppState, username: &str, admin: bool) -> (Uuid, Uuid) {
    auth::insert_account(
        state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: username.into(),
            password: "Account deletion password".into(),
            adult: true,
            admin,
        },
    )
    .await
    .unwrap();
    sqlx::query_as(
        "SELECT a.id,p.id FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.username=$1",
    )
    .bind(username)
    .fetch_one(&state.db)
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis"]
async fn deleting_accounts_hands_requests_to_the_administrator() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("accounts_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (owner, owner_profile) = account(&state, "owner", true).await;
    let (guest, guest_profile) = account(&state, "guest", false).await;
    let (token, _) = auth::new_session(&state, owner, owner_profile, "Deletion tests", false)
        .await
        .unwrap();
    auth::new_session(&state, guest, guest_profile, "Guest browser", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let state = &state;
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let delete = |id: Uuid| {
            client
                .request(Method::DELETE, format!("{origin}/api/v1/accounts/{id}"))
                .bearer_auth(&token)
                .send()
        };
        let (kept, duplicate, shared) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        for (id, profile, external) in [
            (kept, guest_profile, "1"),
            (duplicate, guest_profile, "2"),
            (shared, owner_profile, "2"),
        ] {
            sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,provider,external_id) VALUES($1,$2,'movie','Heat','monitoring','tmdb',$3)")
                .bind(id)
                .bind(profile)
                .bind(external)
                .execute(&state.db)
                .await
                .unwrap();
            sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
                .bind(id)
                .bind(profile)
                .execute(&state.db)
                .await
                .unwrap();
        }
        sqlx::query("INSERT INTO playlists(id,profile_id,name) VALUES(gen_random_uuid(),$1,'Mix')")
            .bind(guest_profile)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO audit_events(account_id,action) VALUES($1,'guest_action')")
            .bind(guest)
            .execute(&state.db)
            .await
            .unwrap();
        let own = delete(owner).await.unwrap();
        assert_eq!(own.status(), StatusCode::CONFLICT);
        assert_eq!(own.json::<Value>().await.unwrap()["error"], "own_account");
        let removed = delete(guest).await.unwrap();
        assert_eq!(removed.status(), StatusCode::NO_CONTENT);
        let outcome: (i64, Uuid, String, Uuid, String, bool, i64, i64, bool, bool) = sqlx::query_as(
            "SELECT (SELECT count(*) FROM accounts),
                (SELECT profile_id FROM requests WHERE id=$1),(SELECT status FROM requests WHERE id=$1),
                (SELECT profile_id FROM requests WHERE id=$2),(SELECT status FROM requests WHERE id=$2),
                EXISTS(SELECT 1 FROM request_interests WHERE request_id=$1 AND profile_id=$4),
                (SELECT count(*) FROM playlists),(SELECT count(*) FROM sessions),
                EXISTS(SELECT 1 FROM audit_events WHERE action='guest_action' AND account_id IS NULL),
                EXISTS(SELECT 1 FROM audit_events WHERE action='account_deleted' AND object_id=$3 AND account_id=$5)",
        )
        .bind(kept)
        .bind(duplicate)
        .bind(guest)
        .bind(owner_profile)
        .bind(owner)
        .fetch_one(&state.db)
        .await
        .unwrap();
        assert_eq!(
            outcome,
            (
                1,
                owner_profile,
                "monitoring".into(),
                owner_profile,
                "cancelled".into(),
                true,
                0,
                1,
                true,
                true
            )
        );
        let missing = delete(guest).await.unwrap();
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    })
    .catch_unwind()
    .await;
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
