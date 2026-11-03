use super::{
    credentials_support,
    fixture::{Actor, Fixture, response_json},
};
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::Value;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and actual device-issued invitations"]
async fn device_invitations_keep_the_issuing_grant_across_rotation_and_expire_with_that_grant() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("device-inviter",true,true).await;
        let credential = credentials_support::pair(&fixture.client,&fixture.origin,&owner.token,true).await;
        let session = credential["session_id"].as_str().unwrap().parse::<Uuid>().unwrap();
        let mut issuer = Actor { account:owner.account,profile:owner.profile,session,token:credential["access_token"].as_str().unwrap().to_owned() };
        let invitation = fixture.invite(&issuer).await;
        sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
            .bind(session).execute(&fixture.state.db).await.unwrap();
        let challenge = response_json(fixture.claim(&invitation).await,200).await;
        assert_eq!(fixture.approve(&issuer,&challenge).await.status(),401);
        let current = credentials_support::refresh(&fixture.client,&fixture.origin,&credential).await;
        assert_eq!(current["session_id"],credential["session_id"]);
        issuer.token = current["access_token"].as_str().unwrap().to_owned();
        assert_eq!(fixture.approve(&issuer,&challenge).await.status(),200);
        let accepted = response_json(fixture.poll(&challenge).await,200).await;
        let identity = response_json(fixture.request(Method::GET,"/api/v1/auth/me",accepted["access_token"].as_str(),Value::Null).await,200).await;
        assert_eq!(identity["profile_id"],owner.profile.to_string());
        assert_eq!(identity["admin"],false);
        assert_eq!(identity["unlocked"],false);
        let next = fixture.invite(&issuer).await;
        sqlx::query("UPDATE device_refresh_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE session_id=$1 AND used_at IS NULL")
            .bind(session).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.claim(&next).await.status(),404);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
