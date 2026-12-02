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
async fn administrators_delete_movie_files_from_disk() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("movie_files_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    for (username, admin) in [("owner", true), ("viewer", false)] {
        auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: username.into(),
                password: "Movie file deletion password".into(),
                adult: true,
                admin,
            },
        )
        .await
        .unwrap();
    }
    let mut tokens = Vec::new();
    for username in ["owner", "viewer"] {
        let (account, profile): (Uuid, Uuid) = sqlx::query_as(
            "SELECT a.id,p.id FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.username=$1",
        )
        .bind(username)
        .fetch_one(&state.db)
        .await
        .unwrap();
        let (token, _) = auth::new_session(&state, account, profile, "Movie file tests", false)
            .await
            .unwrap();
        tokens.push((token, account, profile));
    }
    let (state, origin, api) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let state = &state;
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let call = |token: &str, method, path: String| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(token)
                .json(&Value::Null)
                .send()
        };
        let (owner, owner_account, owner_profile) = &tokens[0];
        let (viewer, _, _) = &tokens[1];
        let media = directory.path().join("media");
        let folder = media.join("Movies").join("TV");
        let title = folder.join("Heat (1995)");
        tokio::fs::create_dir_all(&title).await.unwrap();
        let created: Value = client
            .post(format!("{origin}/api/v1/libraries"))
            .bearer_auth(owner)
            .json(&json!({"name":"Movies","roots":[{"folder":media}]}))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let library: Uuid = created["id"].as_str().unwrap().parse().unwrap();
        let (movie, edition) = (Uuid::new_v4(), Uuid::new_v4());
        sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title) VALUES($1,$2,'heat','Heat','heat')")
            .bind(movie)
            .bind(library)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'')")
            .bind(edition)
            .bind(movie)
            .bind(library)
            .execute(&state.db)
            .await
            .unwrap();
        let mut versions = Vec::new();
        for name in ["Heat (1995) - 1080p.mkv", "Heat (1995) - 2160p.mkv"] {
            let (item, file) = (Uuid::new_v4(), Uuid::new_v4());
            let path = title.join(name);
            tokio::fs::write(&path, b"movie").await.unwrap();
            for statement in [
                "INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Heat','heat')",
                "INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)",
                "INSERT INTO media_files(id,item_id,path,size,fingerprint,probe,file_revision) VALUES($5,$1,$6,5,'fingerprint','{}',repeat('a',64))",
            ] {
                sqlx::query(statement)
                    .bind(item)
                    .bind(library)
                    .bind(movie)
                    .bind(edition)
                    .bind(file)
                    .bind(path.to_string_lossy().as_ref())
                    .execute(&state.db)
                    .await
                    .unwrap();
            }
            versions.push((item, file, path));
        }
        let (first_item, first_file, first_path) = &versions[0];
        let (second_item, second_file, second_path) = &versions[1];
        let subtitle = title.join("Heat (1995) - 1080p.en.srt");
        tokio::fs::write(&subtitle, b"1").await.unwrap();
        sqlx::query("INSERT INTO media_subtitles(id,file_id,path,size,modified_at,fingerprint,codec,metadata) VALUES(gen_random_uuid(),$1,$2,1,0,repeat('b',64),'subrip','{}')")
            .bind(first_file)
            .bind(subtitle.to_string_lossy().as_ref())
            .execute(&state.db)
            .await
            .unwrap();
        let session: Uuid = sqlx::query_scalar(
            "SELECT id FROM sessions WHERE account_id=$1",
        )
        .bind(owner_account)
        .fetch_one(&state.db)
        .await
        .unwrap();
        sqlx::query("INSERT INTO playback_sessions(id,session_id,file_id,ticket_hash,plan,expires_at,profile_id,source_fingerprint) VALUES(gen_random_uuid(),$1,$2,'ticket','{}',now()+interval '1 hour',$3,'fingerprint')")
            .bind(session)
            .bind(first_file)
            .bind(owner_profile)
            .execute(&state.db)
            .await
            .unwrap();

        let denied = call(viewer, Method::DELETE, format!("/movies/{movie}/files/{first_file}"))
            .await
            .unwrap();
        assert_eq!(denied.status(), StatusCode::FORBIDDEN);
        let playing = call(owner, Method::DELETE, format!("/movies/{movie}/files/{first_file}"))
            .await
            .unwrap();
        assert_eq!(playing.status(), StatusCode::CONFLICT);
        assert_eq!(playing.json::<Value>().await.unwrap()["error"], "file_playing");
        assert!(tokio::fs::try_exists(first_path).await.unwrap());

        sqlx::query("UPDATE playback_sessions SET cancelled=true")
            .execute(&state.db)
            .await
            .unwrap();
        let deleted = call(owner, Method::DELETE, format!("/movies/{movie}/files/{first_file}"))
            .await
            .unwrap();
        assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
        assert!(!tokio::fs::try_exists(first_path).await.unwrap());
        assert!(!tokio::fs::try_exists(&subtitle).await.unwrap());
        assert!(tokio::fs::try_exists(second_path).await.unwrap());
        let remaining: (bool, bool, bool, bool) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM items WHERE id=$1),EXISTS(SELECT 1 FROM media_files WHERE id=$2),EXISTS(SELECT 1 FROM items WHERE id=$3),EXISTS(SELECT 1 FROM audit_events WHERE action='media_file_deleted' AND object_id=$2)",
        )
        .bind(first_item)
        .bind(first_file)
        .bind(second_item)
        .fetch_one(&state.db)
        .await
        .unwrap();
        assert_eq!(remaining, (false, false, true, true));

        let all = call(owner, Method::DELETE, format!("/movies/{movie}/files"))
            .await
            .unwrap();
        assert_eq!(all.status(), StatusCode::NO_CONTENT);
        assert!(!tokio::fs::try_exists(second_path).await.unwrap());
        let kept: (bool, bool) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM items WHERE id=$1),EXISTS(SELECT 1 FROM media_files WHERE id=$2)",
        )
        .bind(second_item)
        .bind(second_file)
        .fetch_one(&state.db)
        .await
        .unwrap();
        assert_eq!(kept, (true, false));
        let detail = call(owner, Method::GET, format!("/movies/{movie}"))
            .await
            .unwrap();
        assert_eq!(detail.status(), StatusCode::OK);
        assert_eq!(detail.json::<Value>().await.unwrap()["movie"]["available_count"], 0);
        let empty = call(owner, Method::DELETE, format!("/movies/{movie}/files"))
            .await
            .unwrap();
        assert_eq!(empty.status(), StatusCode::NOT_FOUND);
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
