#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn a_profile_switch_cannot_escape_a_completed_role_change_while_waiting_for_its_session() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome=std::panic::AssertUnwindSafe(async {
        let account=auth::insert_account(&state,AccountInput{username:"profile-transition".into(),password:security::token(),admin:true,adult:true}).await.unwrap();
        let source:Uuid=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
        let target=Uuid::new_v4();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Other adult',true)").bind(target).bind(account).execute(&state.db).await.unwrap();
        let(token,identity)=auth::new_session(&state,account,source,"Profile browser",false).await.unwrap();
        let mut hold=state.db.begin().await.unwrap();
        sqlx::query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE").bind(identity.session_id).fetch_one(&mut *hold).await.unwrap();
        let client=Client::new();
        let request=client.post(format!("{origin}/api/v1/profiles/{target}/activate")).bearer_auth(&token)
            .header("X-Foxytail-Profile",source.to_string()).header("X-Foxytail-Permissions",identity.permissions_version.to_string());
        let changing=tokio::spawn(async move {request.send().await.unwrap()});
        tokio::time::timeout(Duration::from_secs(5),async {
            loop {
                let waiting:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.wait_event_type='Lock' AND a.query LIKE 'SELECT profile_id FROM sessions WHERE id=%' AND EXISTS(SELECT 1 FROM pg_locks l WHERE l.pid=a.pid AND l.relation='sessions'::regclass))").fetch_one(&state.db).await.unwrap();
                if waiting {break;}
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.expect("Profile transition did not reach its authorization barrier");
        sqlx::query("UPDATE profiles SET adult=false WHERE id=$1").bind(source).execute(&mut *hold).await.unwrap();
        hold.commit().await.unwrap();
        let response=changing.await.unwrap();
        assert_eq!(response.status(),409);
        assert_eq!(response.json::<Value>().await.unwrap()["error"],"session_changed");
        let selected:Uuid=sqlx::query_scalar("SELECT profile_id FROM sessions WHERE id=$1").bind(identity.session_id).fetch_one(&state.db).await.unwrap();assert_eq!(selected,source);
        let current=client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(&token).send().await.unwrap();assert_eq!(current.status(),200);
        let current:Value=current.json().await.unwrap();assert_eq!(current["adult"],false);assert_eq!(current["admin"],false);
        let direct=client.post(format!("{origin}/api/v1/profiles/{target}/activate")).bearer_auth(&token).send().await.unwrap();assert_eq!(direct.status(),403);assert_eq!(direct.json::<Value>().await.unwrap(),json!({"error":"reauthentication_required"}));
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
