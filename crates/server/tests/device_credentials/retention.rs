use super::{Fixture, paired, refresh, response_json};
use futures_util::FutureExt;
use media_server::security;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn expired_retry_replies_are_cleared_once_without_rewriting_retired_credentials() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (_, credential) = paired(&fixture, "refresh-retention-owner").await;
        let hash = security::digest(credential["refresh_token"].as_str().unwrap());
        let first = response_json(refresh(&fixture, &credential, Uuid::new_v4()).await, 200).await;
        let cached: bool = sqlx::query_scalar(
            "SELECT response IS NOT NULL FROM device_refresh_credentials WHERE token_hash=$1",
        )
        .bind(&hash)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        assert!(cached);
        sqlx::query("UPDATE device_refresh_credentials SET retry_until=clock_timestamp()-interval '1 second' WHERE token_hash=$1")
            .bind(&hash)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let second = response_json(refresh(&fixture, &first, Uuid::new_v4()).await, 200).await;
        let cleared: (String, bool) = sqlx::query_as(
            "SELECT xmin::text,response IS NULL FROM device_refresh_credentials WHERE token_hash=$1",
        )
        .bind(&hash)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        assert!(cleared.1);
        let request = Uuid::new_v4();
        let third = response_json(refresh(&fixture, &second, request).await, 200).await;
        let unchanged: (String, bool) = sqlx::query_as(
            "SELECT xmin::text,response IS NULL FROM device_refresh_credentials WHERE token_hash=$1",
        )
        .bind(&hash)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        assert_eq!(unchanged, cleared);
        let retry = response_json(refresh(&fixture, &second, request).await, 200).await;
        assert!(retry["access_token"] == third["access_token"]);
        assert!(retry["refresh_token"] == third["refresh_token"]);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
