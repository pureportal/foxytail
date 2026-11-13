#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn playlist_pages_bound_results_preserve_order_and_isolate_continuations() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let result = std::panic::AssertUnwindSafe(async {
        let owner = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0, username:"playlist-owner".into(), password:security::token(), admin:true, adult:true }).await.unwrap();
        let profile:Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(owner).fetch_one(&state.db).await.unwrap();
        let (token, _) = auth::new_session(&state, owner, profile, "Playlist owner", false).await.unwrap();
        let (second_token, _) = auth::new_session(&state, owner, profile, "Another device", false).await.unwrap();
        let viewer = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0, username:"playlist-viewer".into(), password:security::token(), admin:false, adult:false }).await.unwrap();
        let viewer_profile:Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(viewer).fetch_one(&state.db).await.unwrap();
        let (viewer_token, _) = auth::new_session(&state, viewer, viewer_profile, "Viewer", false).await.unwrap();
        sqlx::query("INSERT INTO playlists(id,profile_id,name) SELECT gen_random_uuid(),$1,'Playlist ' || lpad((n / 2)::text,5,'0') FROM generate_series(1,10001) n").bind(profile).execute(&state.db).await.unwrap();
        let literal = Uuid::new_v4();
        sqlx::query("INSERT INTO playlists(id,profile_id,name) VALUES($1,$2,$3),(gen_random_uuid(),$2,'Mix 100 α'),(gen_random_uuid(),$4,'Another profile')")
            .bind(literal).bind(profile).bind("Mix %_\\ α").bind(viewer_profile).execute(&state.db).await.unwrap();
        let client=Client::new();
        let route=format!("{origin}/api/v1/music/playlists");
        let first=client.get(&route).bearer_auth(&token).send().await.unwrap();
        assert_eq!(first.status(),200);
        let bytes=first.bytes().await.unwrap();
        assert!(bytes.len()<30000);
        let first:Value=serde_json::from_slice(&bytes).unwrap();
        assert_eq!(first["items"].as_array().unwrap().len(),50);
        assert!(first["items"].as_array().unwrap().iter().all(|item|item.get("items").is_none()&&item.get("rules").is_none()));
        let cursor=first["next_cursor"].as_str().unwrap();
        for credential in [&second_token,&viewer_token] {
            assert_eq!(client.get(&route).bearer_auth(credential).query(&[("cursor",cursor)]).send().await.unwrap().status(),400);
        }
        assert_eq!(client.get(&route).bearer_auth(&token).query(&[("cursor",cursor),("query","changed")]).send().await.unwrap().status(),400);
        let tampered=format!("{cursor}x");
        assert_eq!(client.get(&route).bearer_auth(&token).query(&[("cursor",tampered.as_str())]).send().await.unwrap().status(),400);
        for query in [vec![("limit","0")],vec![("limit","201")],vec![("query","\n")],vec![("unknown","value")]] {
            assert_eq!(client.get(&route).bearer_auth(&token).query(&query).send().await.unwrap().status(),400);
        }
        assert_eq!(client.get(&route).bearer_auth(&token).query(&[("query","😀".repeat(201))]).send().await.unwrap().status(),400);
        let found:Value=client.get(&route).bearer_auth(&token).query(&[("query","%_\\")]).send().await.unwrap().json().await.unwrap();
        assert_eq!(found["items"].as_array().unwrap().len(),1);
        assert_eq!(found["items"][0]["id"],literal.to_string());
        assert!(found["next_cursor"].is_null());
        let unicode:Value=client.get(&route).bearer_auth(&token).query(&[("query","α")]).send().await.unwrap().json().await.unwrap();
        assert_eq!(unicode["items"].as_array().unwrap().len(),2);
        let expected:Vec<Uuid>=sqlx::query_scalar("SELECT id FROM playlists WHERE profile_id=$1 ORDER BY lower(name),id").bind(profile).fetch_all(&state.db).await.unwrap();
        let anchor=Uuid::parse_str(first["items"][49]["id"].as_str().unwrap()).unwrap();
        assert_eq!(anchor,expected[49]);
        sqlx::query("DELETE FROM playlists WHERE id=$1").bind(anchor).execute(&state.db).await.unwrap();
        let after_delete:Value=client.get(&route).bearer_auth(&token).query(&[("cursor",cursor),("limit","200")]).send().await.unwrap().json().await.unwrap();
        let after_ids:Vec<Uuid>=after_delete["items"].as_array().unwrap().iter().map(|item|Uuid::parse_str(item["id"].as_str().unwrap()).unwrap()).collect();
        assert_eq!(after_ids,expected[50..250]);
        let mut actual=Vec::new();
        let mut next=None::<String>;
        loop {
            let mut request=client.get(&route).bearer_auth(&token).query(&[("limit","200")]);
            if let Some(cursor)=&next { request=request.query(&[("cursor",cursor)]); }
            let response=request.send().await.unwrap();
            assert_eq!(response.status(),200);
            let page:Value=response.json().await.unwrap();
            assert!(page["items"].as_array().unwrap().len()<=200);
            actual.extend(page["items"].as_array().unwrap().iter().map(|item|Uuid::parse_str(item["id"].as_str().unwrap()).unwrap()));
            next=page["next_cursor"].as_str().map(str::to_owned);
            if next.is_none() { break; }
        }
        assert_eq!(actual.len(),10002);
        assert_eq!(actual.iter().collect::<HashSet<_>>().len(),actual.len());
        assert_eq!(actual,expected.into_iter().filter(|id|*id!=anchor).collect::<Vec<_>>());
        let viewer:Value=client.get(&route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(viewer["items"].as_array().unwrap().len(),1);
        assert_eq!(viewer["items"][0]["name"],"Another profile");
        assert_eq!(viewer["next_cursor"],Value::Null);
        assert_eq!(client.get(&route).send().await.unwrap().status(),401);
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}
