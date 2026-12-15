use super::{device_credentials, support::run_case};
use reqwest::Method;
use serde_json::Value;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled downloader"]
async fn accepted_device_submissions_survive_access_expiry_and_reject_expired_grants() {
    run_case(|fixture| async move {
        for expire_grant in [false,true] {
            let approver = super::browser::for_bearer(&fixture.state,&fixture.token).await;
            let credential = device_credentials::pair(&fixture.client,&fixture.origin,&approver).await;
            let session = credential["session_id"].as_str().unwrap().parse::<Uuid>().unwrap();
            let mut device = fixture.clone();
            device.token = credential["access_token"].as_str().unwrap().to_owned();
            let request = device.request(false).await;
            let acquisition = device.start(request).await;
            let previous_posts = fixture.posts();
            sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
                .bind(session).execute(&fixture.state.db).await.unwrap();
            assert_eq!(device.call(Method::GET,"/api/v1/auth/me",Value::Null,&device.token).await.status(),401);
            if expire_grant {
                sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
                    .bind(session).execute(&fixture.state.db).await.unwrap();
            }
            device.dispatch(acquisition).await;
            if expire_grant {
                assert_eq!(fixture.posts(),previous_posts);
                assert_eq!(fixture.inspect(acquisition).await["status"],"needs_attention");
            } else {
                assert_eq!(fixture.posts(),previous_posts+1);
                let current = device_credentials::refresh(&fixture.client,&fixture.origin,device_credentials::TV_CLIENT,&credential).await;
                device.token = current["access_token"].as_str().unwrap().to_owned();
                assert_eq!(device.inspect(acquisition).await["status"],"submitted");
            }
        }
    }).await;
}
