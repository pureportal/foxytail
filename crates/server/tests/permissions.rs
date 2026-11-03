#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

async fn version(state: &AppState, profile: Uuid) -> Uuid {
    sqlx::query_scalar("SELECT permissions_version FROM profiles WHERE id=$1")
        .bind(profile)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn permission_changes_reject_stale_clients_relock_cancel_tickets_and_close_event_streams() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput {
            username: "permission-owner".into(), password: security::token(), admin: true, adult: true,
        }).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let sibling = Uuid::new_v4();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Sibling',true)")
            .bind(sibling).bind(account).execute(&state.db).await.unwrap();
        let other = auth::insert_account(&state, AccountInput {
            username: "permission-unrelated".into(), password: security::token(), admin: false, adult: true,
        }).await.unwrap();
        let unrelated: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(other).fetch_one(&state.db).await.unwrap();
        let (token, login) = auth::new_session(&state, account, profile, "Permission viewer", true).await.unwrap();
        let (_, other_login) = auth::new_session(&state, other, unrelated, "Unrelated viewer", true).await.unwrap();
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes'")
            .execute(&state.db).await.unwrap();
        let library = Uuid::new_v4();
        let item = Uuid::new_v4();
        let file = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,protected) VALUES($1,'Permission private',true) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path) SELECT gen_random_uuid(),id,'adult',$2 FROM library")
            .bind(library).bind(directory.path().to_str().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Permission fixture','permission fixture')")
            .bind(item).bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES($1,$2,$3,1,$4,$4,'{}')")
            .bind(file).bind(item).bind(directory.path().join("fixture.mp4").to_str().unwrap()).bind("a".repeat(64)).execute(&state.db).await.unwrap();
        let before = version(&state, profile).await;
        let sibling_before = version(&state, sibling).await;
        let unrelated_before = version(&state, unrelated).await;
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
            .bind(library).bind(profile).execute(&state.db).await.unwrap();
        assert_eq!(version(&state, profile).await, before);
        let ordinary_library = Uuid::new_v4();
        let ordinary_item = Uuid::new_v4();
        let ordinary_file = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Ordinary permission library') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path) SELECT gen_random_uuid(),id,'movie',$2 FROM library")
            .bind(ordinary_library).bind(directory.path().join("ordinary").to_str().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Ordinary permission fixture','ordinary permission fixture')")
            .bind(ordinary_item).bind(ordinary_library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES($1,$2,$3,1,$4,$4,'{}')")
            .bind(ordinary_file).bind(ordinary_item).bind(directory.path().join("ordinary/fixture.mp4").to_str().unwrap()).bind("b".repeat(64)).execute(&state.db).await.unwrap();
        let mut tickets = Vec::new();
        for (session, target, source) in [(login.session_id, profile, file), (login.session_id, profile, ordinary_file), (other_login.session_id, unrelated, file)] {
            let id = Uuid::new_v4();
            sqlx::query("INSERT INTO playback_sessions(id,session_id,profile_id,file_id,source_fingerprint,ticket_hash,plan,expires_at) VALUES($1,$2,$3,$4,$5,$6,'{}',now()+interval '30 minutes')")
                .bind(id).bind(session).bind(target).bind(source).bind(if source==file {"a".repeat(64)} else {"b".repeat(64)}).bind(security::digest(&security::token())).execute(&state.db).await.unwrap();
            tickets.push(id);
        }
        let client = Client::new();
        let call = |method, path: &str, scope: Option<Uuid>, cookie: bool, csrf: &str| {
            let mut request = client.request(method, format!("{origin}{path}"))
                .header("X-CSRF-Token", csrf).header("X-Foxytail-Profile", profile.to_string());
            request = if cookie { request.header("Cookie", format!("media_session={token}")) }
                else { request.bearer_auth(&token) };
            if let Some(scope) = scope { request = request.header("X-Foxytail-Permissions", scope.to_string()); }
            request.send()
        };
        assert_eq!(call(Method::GET, &format!("/api/v1/items/{item}"), Some(before), false, &login.csrf).await.unwrap().status(), 200);
        let invalid = client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(&token)
            .header("X-Foxytail-Permissions", "invalid").send().await.unwrap();
        assert_eq!(invalid.status(), 400);
        assert_eq!(invalid.json::<Value>().await.unwrap()["error"], "invalid_permission_scope");
        let denied = call(Method::PUT, &format!("/api/v1/items/{item}/favorite"), Some(before), true, "wrong").await.unwrap();
        assert_eq!(denied.status(), 403);
        assert_eq!(denied.json::<Value>().await.unwrap()["error"], "csrf_rejected");
        sqlx::query("INSERT INTO events(profile_id,kind,payload) VALUES($1,'permission_fixture',$2)")
            .bind(profile).bind(json!({"marker":"before-change"})).execute(&state.db).await.unwrap();
        let mut events = call(Method::GET, "/api/v1/events", None, true, &login.csrf).await.unwrap();
        assert_eq!(events.status(), 200);
        let first = tokio::time::timeout(Duration::from_secs(5), events.chunk()).await.unwrap().unwrap().unwrap();
        assert!(String::from_utf8_lossy(&first).contains("before-change"));
        let mut transaction = state.db.begin().await.unwrap();
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2")
            .bind(library).bind(profile).execute(&mut *transaction).await.unwrap();
        transaction.rollback().await.unwrap();
        assert_eq!(version(&state, profile).await, before);
        let mut event_hold = state.db.begin().await.unwrap();
        sqlx::query("LOCK TABLE events IN ACCESS EXCLUSIVE MODE").execute(&mut *event_hold).await.unwrap();
        let receiving = tokio::spawn(async move {
            tokio::time::timeout(Duration::from_secs(10), events.chunk()).await.unwrap().unwrap()
        });
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        loop {
            let blocked: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='events'::regclass AND mode='AccessShareLock' AND NOT granted)")
                .fetch_one(&state.db).await.unwrap();
            if blocked { break; }
            assert!(tokio::time::Instant::now() < deadline, "Event read did not reach its authorization race barrier");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2")
            .bind(library).bind(profile).execute(&state.db).await.unwrap();
        let changed = version(&state, profile).await;
        assert_ne!(changed, before);
        assert_eq!(version(&state, sibling).await, sibling_before);
        assert_eq!(version(&state, unrelated).await, unrelated_before);
        for (index, id) in tickets.iter().enumerate() {
            let cancelled: bool = sqlx::query_scalar("SELECT cancelled FROM playback_sessions WHERE id=$1")
                .bind(id).fetch_one(&state.db).await.unwrap();
            assert_eq!(cancelled, index < 2);
        }
        sqlx::query("INSERT INTO events(profile_id,kind,payload) VALUES($1,'permission_fixture',$2)")
            .bind(profile).bind(json!({"marker":"after-change"})).execute(&mut *event_hold).await.unwrap();
        event_hold.commit().await.unwrap();
        assert!(receiving.await.unwrap().is_none());
        for (method, path, cookie) in [
            (Method::GET, "/api/v1/auth/me".to_owned(), false),
            (Method::GET, "/api/v1/items".to_owned(), true),
            (Method::PUT, format!("/api/v1/items/{item}/favorite"), false),
            (Method::PUT, format!("/api/v1/items/{item}/favorite"), true),
        ] {
            let stale = call(method, &path, Some(before), cookie, &login.csrf).await.unwrap();
            assert_eq!(stale.status(), 409);
            assert_eq!(stale.json::<Value>().await.unwrap()["error"], "session_changed");
        }
        let restored = call(Method::GET, "/api/v1/auth/me", None, true, &login.csrf).await.unwrap();
        assert_eq!(restored.status(), 200);
        let restored: Value = restored.json().await.unwrap();
        assert_eq!(restored["session_id"], json!(login.session_id));
        assert_eq!(restored["permissions_version"], json!(changed));
        assert_eq!(restored["unlocked"], false);
        assert_eq!(call(Method::GET, &format!("/api/v1/items/{item}"), Some(changed), false, &login.csrf).await.unwrap().status(), 404);
        let (revoked, unlocked): (bool, bool) = sqlx::query_as("SELECT revoked,unlocked_until IS NOT NULL FROM sessions WHERE id=$1")
            .bind(login.session_id).fetch_one(&state.db).await.unwrap();
        assert!(!revoked && !unlocked);
        let unaffected: bool = sqlx::query_scalar("SELECT unlocked_until IS NOT NULL FROM sessions WHERE id=$1")
            .bind(other_login.session_id).fetch_one(&state.db).await.unwrap();
        assert!(unaffected);
        sqlx::query("UPDATE accounts SET admin=admin,adult=adult WHERE id=$1")
            .bind(account).execute(&state.db).await.unwrap();
        assert_eq!(version(&state, profile).await, changed);
        sqlx::query("UPDATE accounts SET admin=false WHERE id=$1")
            .bind(account).execute(&state.db).await.unwrap();
        let role_changed = version(&state, profile).await;
        let sibling_role_changed = version(&state, sibling).await;
        assert_ne!(role_changed, changed);
        assert_ne!(sibling_role_changed, sibling_before);
        assert_eq!(version(&state, unrelated).await, unrelated_before);
        sqlx::query("UPDATE profiles SET adult=false WHERE id=$1")
            .bind(profile).execute(&state.db).await.unwrap();
        assert_ne!(version(&state, profile).await, role_changed);
        assert_eq!(version(&state, sibling).await, sibling_role_changed);
        assert_eq!(version(&state, unrelated).await, unrelated_before);
        sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1")
            .bind(login.session_id).execute(&state.db).await.unwrap();
        let revoked = call(Method::PUT, &format!("/api/v1/items/{item}/favorite"), None, true, &login.csrf).await.unwrap();
        assert_eq!(revoked.status(), 401);
        assert_eq!(revoked.json::<Value>().await.unwrap()["error"], "sign_in_required");
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
