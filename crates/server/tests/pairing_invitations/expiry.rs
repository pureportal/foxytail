use super::fixture::{Fixture, response_json};
use futures_util::FutureExt;
use media_server::AppState;
use std::time::Duration;
use uuid::Uuid;

async fn wait_for_query(state: &AppState, prefix: &str) {
    tokio::time::timeout(Duration::from_secs(5),async {
        loop {
            let waiting:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE $1 AND query NOT LIKE '%pg_stat_activity%')").bind(format!("{prefix}%")).fetch_one(&state.db).await.unwrap();
            if waiting {break;}
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.expect("Invitation did not reach its database barrier");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn invitation_expiry_is_checked_after_authorization_and_session_insertion_waits() {
    let fixture = Fixture::new().await;
    let outcome=std::panic::AssertUnwindSafe(async {
        let owner=fixture.actor("invitation-locks",true,true).await;
        for phase in ["issuer","insert","refresh-insert"] {
            let invitation=fixture.invite(&owner).await;
            let challenge=response_json(fixture.claim(&invitation).await,200).await;
            assert_eq!(fixture.approve(&owner,&challenge).await.status(),200);
            let id=Uuid::parse_str(invitation["id"].as_str().unwrap()).unwrap();
            let expiry:chrono::DateTime<chrono::Utc>=sqlx::query_scalar("UPDATE pairing SET expires_at=clock_timestamp()+interval '3 seconds' WHERE user_code=$1 RETURNING expires_at").bind(challenge["user_code"].as_str().unwrap().replace('-',"")).fetch_one(&fixture.state.db).await.unwrap();
            if phase=="issuer" {sqlx::query("UPDATE pairing_invitations SET expires_at=$1 WHERE id=$2").bind(expiry).bind(id).execute(&fixture.state.db).await.unwrap();}
            let mut hold=fixture.state.db.begin().await.unwrap();
            if phase=="issuer" {sqlx::query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE").bind(owner.browser.session_id).fetch_one(&mut *hold).await.unwrap();}
            else if phase=="insert" {sqlx::query("LOCK TABLE sessions IN SHARE MODE").execute(&mut *hold).await.unwrap();}
            else {sqlx::query("LOCK TABLE refresh_credentials IN SHARE MODE").execute(&mut *hold).await.unwrap();}
            let client=fixture.client.clone();
            let url=format!("{}/oauth/token",fixture.origin);
            let code=challenge["device_code"].as_str().unwrap().to_owned();
            let pending=tokio::spawn(async move {client.post(url).form(&[("grant_type","urn:ietf:params:oauth:grant-type:device_code"),("client_id","foxytail-tv"),("device_code",&code)]).send().await.unwrap()});
            wait_for_query(&fixture.state,match phase {"issuer"=>"WITH locked_identity","insert"=>"INSERT INTO sessions",_=>"INSERT INTO refresh_credentials"}).await;
            loop {
                let expired:bool=sqlx::query_scalar("SELECT clock_timestamp()>$1").bind(expiry).fetch_one(&fixture.state.db).await.unwrap();
                if expired {break;}
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            hold.commit().await.unwrap();
            let rejected=pending.await.unwrap();
            assert!(matches!(rejected.status().as_u16(),400|404),"{phase}");
            let devices:i64=sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device").fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(devices,0,"{phase}");
            let credentials:i64=sqlx::query_scalar("SELECT count(*) FROM refresh_credentials r JOIN sessions s ON s.id=r.session_id WHERE s.device").fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(credentials,0,"{phase}");
        }
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
