#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput, Identity},
    config::Config,
};
use reqwest::Client;
use serde_json::{Value, json};
use uuid::Uuid;

async fn user(state: &AppState, name: &str, admin: bool) -> (String, Identity) {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: name.into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            adult: true,
            admin,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    auth::new_session(state, account, profile, "Approval test", false)
        .await
        .unwrap()
}

async fn set_policy(
    client: &Client,
    route: &str,
    token: &str,
    auto_approve: bool,
    limit: Option<i32>,
) -> Value {
    let current = client.get(route).bearer_auth(token).send().await.unwrap();
    assert_eq!(current.status(), 200);
    let current: Value = current.json().await.unwrap();
    let response = client
        .put(route)
        .bearer_auth(token)
        .json(
            &json!({"revision":current["revision"],"dailyLimit":limit,"autoApprove":auto_approve}),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

async fn request(client: &Client, route: &str, token: &str, title: &str, protected: bool) -> Value {
    let response = client
        .post(route)
        .bearer_auth(token)
        .json(&json!({"kind":if protected {"adult"} else {"movie"},"title":title,"protected":protected}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn approval_policies_control_new_and_shared_requests_without_bypassing_quotas() {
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
        let client = Client::new();
        let (admin_token,admin) = user(&state,"approval-admin",true).await;
        let (viewer_token,viewer) = user(&state,"approval-viewer",false).await;
        let (other_token,_) = user(&state,"approval-other",false).await;
        let route = format!("{origin}/api/v1/requests");
        let policy_route = format!("{origin}/api/v1/profiles/{}/request-policy",viewer.profile_id);
        let initial: Value = client.get(&policy_route).bearer_auth(&admin_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(initial["autoApprove"],false);
        assert_eq!(client.get(&policy_route).bearer_auth(&viewer_token).send().await.unwrap().status(),403);
        assert_eq!(client.put(&policy_route).bearer_auth(&viewer_token).json(&json!({"revision":1,"dailyLimit":null,"autoApprove":true})).send().await.unwrap().status(),403);
        assert_eq!(client.put(&policy_route).bearer_auth(&admin_token).json(&json!({"revision":1,"dailyLimit":null})).send().await.unwrap().status(),422);
        let pending = request(&client,&route,&viewer_token,"Default approval",false).await;
        assert_eq!(pending["status"],"awaiting_approval");
        let (device,_) = auth::new_session(&state,admin.account_id,admin.profile_id,"Viewing only",true).await.unwrap();
        assert_eq!(request(&client,&route,&device,"Viewing device default",false).await["status"],"awaiting_approval");
        let accepted = set_policy(&client,&policy_route,&admin_token,true,Some(2)).await;
        assert_eq!(accepted["autoApprove"],true);
        assert_eq!(request(&client,&route,&viewer_token,"Automatic approval",false).await["status"],"monitoring");
        let shared = request(&client,&route,&other_token,"Shared approval",false).await;
        assert_eq!(shared["status"],"awaiting_approval");
        let denied = client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":"Shared approval"})).send().await.unwrap();
        assert_eq!(denied.status(),429);
        let shared_id: Uuid = shared["id"].as_str().unwrap().parse().unwrap();
        let unchanged: (String,i64,i64) = sqlx::query_as("SELECT status,(SELECT count(*) FROM request_history WHERE request_id=r.id),(SELECT count(*) FROM request_interests WHERE request_id=r.id) FROM requests r WHERE id=$1")
            .bind(shared_id).fetch_one(&state.db).await.unwrap();
        assert_eq!(unchanged,("awaiting_approval".into(),1,1));
        set_policy(&client,&policy_route,&admin_token,true,Some(3)).await;
        let joined = request(&client,&route,&viewer_token,"Shared approval",false).await;
        assert_eq!(joined["id"],shared["id"]);
        assert_eq!(joined["status"],"monitoring");
        assert_eq!(request(&client,&route,&viewer_token,"Shared approval",false).await["status"],"monitoring");
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM request_history WHERE request_id=$1").bind(shared_id).fetch_one(&state.db).await.unwrap(),2);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM events WHERE profile_id=$1 AND kind='request_changed' AND payload->>'request_id'=$2").bind(viewer.profile_id).bind(shared_id.to_string()).fetch_one(&state.db).await.unwrap(),0);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM request_quota_usage WHERE profile_id=$1").bind(viewer.profile_id).fetch_one(&state.db).await.unwrap(),3);
        assert_eq!(request(&client,&route,&viewer_token,"Default approval",false).await["status"],"monitoring");
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM request_quota_usage WHERE profile_id=$1").bind(viewer.profile_id).fetch_one(&state.db).await.unwrap(),3);
        set_policy(&client,&policy_route,&admin_token,false,Some(4)).await;
        assert_eq!(request(&client,&route,&viewer_token,"Approval required again",false).await["status"],"awaiting_approval");
        let admin_pending = request(&client,&route,&other_token,"Administrator joins pending",false).await;
        let promoted = request(&client,&route,&admin_token,"Administrator joins pending",false).await;
        assert_eq!(promoted["id"],admin_pending["id"]);
        assert_eq!(promoted["status"],"monitoring");
        let device_policy = format!("{origin}/api/v1/profiles/{}/request-policy",admin.profile_id);
        set_policy(&client,&device_policy,&admin_token,true,None).await;
        assert_eq!(request(&client,&route,&device,"Viewing device opt-in",false).await["status"],"monitoring");
        verify_locked_policy(&state,&client,&route,&policy_route,&viewer_token,viewer.profile_id).await;
        verify_private_policy(&state,&client,&origin,&route,&policy_route,(&admin_token,&admin),(&viewer_token,&viewer)).await;
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = result {
        std::panic::resume_unwind(error)
    }
}

async fn verify_locked_policy(
    state: &AppState,
    client: &Client,
    route: &str,
    policy_route: &str,
    token: &str,
    profile: Uuid,
) {
    let mut transaction = state.db.begin().await.unwrap();
    sqlx::query("UPDATE request_policies SET auto_approve=true,daily_limit=NULL WHERE profile_id=$1 AND NOT protected")
        .bind(profile).execute(&mut *transaction).await.unwrap();
    let response = tokio::spawn(
        client
            .post(route)
            .bearer_auth(token)
            .json(&json!({"kind":"movie","title":"Approval after row lock"}))
            .send(),
    );
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    loop {
        let waiting: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'INSERT INTO request_policies%')")
            .fetch_one(&state.db).await.unwrap();
        if waiting {
            break;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "Request did not reach the policy lock"
        );
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    sqlx::query("UPDATE request_policies SET auto_approve=false,revision=revision+1 WHERE profile_id=$1 AND NOT protected")
        .bind(profile).execute(&mut *transaction).await.unwrap();
    transaction.commit().await.unwrap();
    let response = response.await.unwrap().unwrap();
    assert_eq!(response.status(), 200);
    let result: Value = response.json().await.unwrap();
    assert_eq!(result["status"], "awaiting_approval");
    assert_eq!(
        client
            .get(policy_route)
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
}

async fn verify_private_policy(
    state: &AppState,
    client: &Client,
    origin: &str,
    route: &str,
    ordinary: &str,
    administrator: (&str, &Identity),
    member: (&str, &Identity),
) {
    let (token, admin) = administrator;
    let (viewer_token, viewer) = member;
    let private = format!("{ordinary}?protected=true");
    assert_eq!(
        client
            .get(&private)
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    sqlx::query(
        "UPDATE sessions SET unlocked_until=clock_timestamp()+interval '1 hour' WHERE id=ANY($1)",
    )
    .bind(vec![admin.session_id, viewer.session_id])
    .execute(&state.db)
    .await
    .unwrap();
    set_policy(client, &private, token, true, Some(1)).await;
    let created = request(
        client,
        route,
        viewer_token,
        "Private automatic approval",
        true,
    )
    .await;
    assert_eq!(created["status"], "monitoring");
    let ordinary: Value = client
        .get(ordinary)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ordinary["autoApprove"], false);
    let visible: Vec<Value> = client
        .get(route)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap()["items"]
        .as_array()
        .unwrap()
        .clone();
    assert!(!visible.iter().any(|value| value["id"] == created["id"]));
    let usage: Value = client
        .get(format!("{origin}/api/v1/requests/quota?protected=true"))
        .bearer_auth(viewer_token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(usage["used"], 1);
    assert_eq!(usage["remaining"], 0);
    sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
        .bind(admin.session_id)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        client
            .put(&private)
            .bearer_auth(token)
            .json(&json!({"revision":2,"dailyLimit":1,"autoApprove":false}))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
}
