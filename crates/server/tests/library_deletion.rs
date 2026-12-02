#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, StatusCode};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and temporary folders"]
async fn deleting_libraries_keeps_files_and_history_but_waits_for_running_work() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("deletion_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "owner".into(),
            password: "Library deletion password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let (account, profile): (Uuid, Uuid) = sqlx::query_as("SELECT account_id,id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Deletion tests", false)
        .await
        .unwrap();
    let session: Uuid = sqlx::query_scalar("SELECT id FROM sessions")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let state = &state;
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        let films = directory.path().join("films");
        let movies = films.join("Movies").join("TV");
        tokio::fs::create_dir_all(&movies).await.unwrap();
        let file = movies.join("Heat (1995).mkv");
        tokio::fs::write(&file, b"movie").await.unwrap();
        let created: Value = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Movies","roots":[{"folder":films}]}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let library: Uuid = created["id"].as_str().unwrap().parse().unwrap();
        let (request, item, media, acquisition, downloader) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        for statement in [
            "INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($5,'sabnzbd','SABnzbd','http://127.0.0.1:1','unused')",
            r#"INSERT INTO requests(id,profile_id,kind,title,status,provider,external_id,source_metadata) VALUES($2,$6,'movie','Heat','available','tmdb','949','{"provider":"tmdb","reference":{"entity":"movie","id":"949","locale":"en-US"},"fields":{"title":"Heat","year":1995},"external_ids":{"tmdb:movie":{"id":"949","entity":"movie"}},"aliases":[],"fetched_at":"2026-01-01T00:00:00Z","attribution":"TMDB"}')"#,
            "INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($3,$1,'movie','Heat','heat')",
            "INSERT INTO media_files(id,item_id,path,size,fingerprint,probe,file_revision) VALUES($4,$3,$7,5,'fingerprint','{}',repeat('a',64))",
            "INSERT INTO request_items(request_id,item_id) VALUES($2,$3)",
            "INSERT INTO acquisitions(id,request_id,fingerprint,status,library_id) VALUES($8,$2,'fingerprint','downloading',$1)",
            "INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,state) VALUES(gen_random_uuid(),$8,$1,'source',$7,'published')",
            "INSERT INTO request_search_monitors(request_id,generation,profile_id,policy,enabled,interval_seconds,next_search_at,automatic_library_id) VALUES($2,gen_random_uuid(),$6,'{}',true,300,now(),$1)",
            "INSERT INTO playback_sessions(id,session_id,file_id,ticket_hash,plan,expires_at,profile_id,source_fingerprint) VALUES(gen_random_uuid(),$9,$4,'ticket','{}',now()+interval '1 hour',$6,'fingerprint')",
        ] {
            sqlx::query(statement)
                .bind(library)
                .bind(request)
                .bind(item)
                .bind(media)
                .bind(downloader)
                .bind(profile)
                .bind(file.to_string_lossy().as_ref())
                .bind(acquisition)
                .bind(session)
                .execute(&state.db)
                .await
                .unwrap();
        }
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '10 minutes' WHERE id=$1")
            .bind(session)
            .execute(&state.db)
            .await
            .unwrap();
        let busy = call(Method::DELETE, format!("/libraries/{library}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(busy.status(), StatusCode::CONFLICT);
        assert_eq!(busy.json::<Value>().await.unwrap()["error"], "library_in_use");
        sqlx::query("UPDATE acquisitions SET status='imported' WHERE id=$1")
            .bind(acquisition)
            .execute(&state.db)
            .await
            .unwrap();
        let deleted = call(Method::DELETE, format!("/libraries/{library}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
        let remaining: (bool, bool, bool, bool, Option<Uuid>, Option<Uuid>, String, bool) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM libraries WHERE id=$1),EXISTS(SELECT 1 FROM items WHERE id=$3),EXISTS(SELECT 1 FROM import_journal),EXISTS(SELECT 1 FROM playback_sessions),
                (SELECT library_id FROM acquisitions WHERE id=$4),(SELECT automatic_library_id FROM request_search_monitors WHERE request_id=$2),
                (SELECT status FROM requests WHERE id=$2),EXISTS(SELECT 1 FROM audit_events WHERE action='library_deleted' AND object_id=$1)",
        )
        .bind(library)
        .bind(request)
        .bind(item)
        .bind(acquisition)
        .fetch_one(&state.db)
        .await
        .unwrap();
        assert_eq!(
            remaining,
            (false, false, false, false, None, None, "needs_attention".into(), true)
        );
        assert_eq!(tokio::fs::read(&file).await.unwrap(), b"movie");
        sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
            .bind(session)
            .execute(&state.db)
            .await
            .unwrap();

        let disks: Vec<Value> = call(Method::GET, "/storage/disks".into(), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let disk = disks[0]["path"].as_str().unwrap();
        let root = std::path::Path::new(disk).join("Media");
        let standard: Value = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Media","roots":[{"disk":disk,"folder":"Media"}]}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let standard: Uuid = standard["id"].as_str().unwrap().parse().unwrap();
        let private: Uuid = sqlx::query_scalar("SELECT id FROM libraries WHERE parent_id=$1")
            .bind(standard)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let schedule: Value = call(
            Method::GET,
            format!("/libraries/{standard}/scan-schedule"),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let scheduled = call(
            Method::PUT,
            format!("/libraries/{standard}/scan-schedule"),
            json!({"interval_seconds":3600,"revision":schedule["revision"]}),
        )
        .await
        .unwrap();
        assert_eq!(scheduled.status(), StatusCode::OK);
        let private_interval: Option<i32> =
            sqlx::query_scalar("SELECT scan_interval_seconds FROM libraries WHERE id=$1")
                .bind(private)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(private_interval, Some(3600));
        let section = call(Method::DELETE, format!("/libraries/{private}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(section.status(), StatusCode::NOT_FOUND);
        let locked = call(Method::DELETE, format!("/libraries/{standard}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(locked.status(), StatusCode::FORBIDDEN);
        assert_eq!(
            locked.json::<Value>().await.unwrap()["error"],
            "protected_unlock_required"
        );
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '10 minutes' WHERE id=$1")
            .bind(session)
            .execute(&state.db)
            .await
            .unwrap();
        let child = call(Method::DELETE, format!("/libraries/{private}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(child.status(), StatusCode::BAD_REQUEST);
        let removed = call(Method::DELETE, format!("/libraries/{standard}"), Value::Null)
            .await
            .unwrap();
        assert_eq!(removed.status(), StatusCode::NO_CONTENT);
        let libraries: i64 = sqlx::query_scalar("SELECT count(*) FROM libraries")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(libraries, 0);
        assert!(tokio::fs::try_exists(root.join("Movies").join("TV")).await.unwrap());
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
