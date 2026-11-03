use super::{Fixture, paired, response_json};
use futures_util::FutureExt;
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

async fn blocked(fixture: &Fixture, pid: i32) {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let waiting: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))",
            )
            .bind(pid)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
            if waiting {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("Refresh did not reach the held database lock");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn expiration_after_session_locks_and_credential_writes_rolls_back_rotation() {
    let fixture = Fixture::new().await;
    let outcome=std::panic::AssertUnwindSafe(async {
        for phase in ["session","credential-write"] {
            let (_,credential)=paired(&fixture,&format!("expiry-{phase}")).await;
            let session:Uuid=credential["session_id"].as_str().unwrap().parse().unwrap();
            let mut hold=fixture.state.db.begin().await.unwrap();
            let pid:i32=sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *hold).await.unwrap();
            if phase=="session" {
                sqlx::query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE").bind(session).fetch_one(&mut *hold).await.unwrap();
            } else {
                sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()+interval '2 seconds' WHERE id=$1").bind(session).execute(&mut *hold).await.unwrap();
                hold.commit().await.unwrap();
                hold=fixture.state.db.begin().await.unwrap();
                sqlx::query("LOCK TABLE device_refresh_credentials IN SHARE MODE").execute(&mut *hold).await.unwrap();
            }
            let client=fixture.client.clone();let origin=fixture.origin.clone();let body=json!({"server_id":credential["server_id"],"refresh_token":credential["refresh_token"],"request_id":Uuid::new_v4()});
            let pending=tokio::spawn(async move{client.post(format!("{origin}/api/v1/auth/device/refresh")).json(&body).send().await.unwrap()});
            let pid=if phase=="session"{pid}else{sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *hold).await.unwrap()};
            blocked(&fixture,pid).await;
            if phase=="session" {
                sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1").bind(session).execute(&mut *hold).await.unwrap();
            } else {
                tokio::time::timeout(Duration::from_secs(4),async {
                    loop {
                        let expired:bool=sqlx::query_scalar("SELECT expires_at<=clock_timestamp() FROM sessions WHERE id=$1").bind(session).fetch_one(&mut *hold).await.unwrap();
                        if expired{break;}
                        tokio::time::sleep(Duration::from_millis(10)).await;
                    }
                }).await.unwrap();
            }
            hold.commit().await.unwrap();
            assert_eq!(response_json(pending.await.unwrap(),401).await["error"],"sign_in_required");
            let unchanged:bool=sqlx::query_scalar("SELECT token_hash=$2 AND (SELECT count(*)=1 AND bool_and(used_at IS NULL) FROM device_refresh_credentials WHERE session_id=$1) FROM sessions WHERE id=$1").bind(session).bind(media_server::security::digest(credential["access_token"].as_str().unwrap())).fetch_one(&fixture.state.db).await.unwrap();
            assert!(unchanged);
        }
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
