#[path = "support/server.rs"]
mod server;

use futures_util::{FutureExt, future::join_all};
use media_server::{
    AppState,
    auth::{self, AccountInput, Identity},
    config::Config,
};
use reqwest::Client;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use uuid::Uuid;

async fn create_user(state: &AppState, name: &str, admin: bool) -> (String, Identity) {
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
    auth::new_session(state, account, profile, "Quota test", false)
        .await
        .unwrap()
}

async fn configure(
    client: &Client,
    origin: &str,
    token: &str,
    profile: Uuid,
    protected: bool,
    limit: Option<i32>,
) -> Value {
    let route = format!("{origin}/api/v1/profiles/{profile}/request-policy?protected={protected}");
    let current = client.get(&route).bearer_auth(token).send().await.unwrap();
    assert_eq!(current.status(), 200);
    let current: Value = current.json().await.unwrap();
    let saved = client
        .put(&route)
        .bearer_auth(token)
        .json(&json!({"revision":current["revision"],"autoApprove":false,"dailyLimit":limit}))
        .send()
        .await
        .unwrap();
    assert_eq!(saved.status(), 200);
    saved.json().await.unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn quotas_serialize_requests_preserve_usage_and_isolate_private_budgets() {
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
        let (admin_token,admin) = create_user(&state,"quota-admin",true).await;
        let (viewer_token,viewer) = create_user(&state,"quota-viewer",false).await;
        let (other_token,other) = create_user(&state,"quota-other",false).await;
        let route = format!("{origin}/api/v1/requests");
        let usage_route = format!("{route}/quota");
        let usage:Value = client.get(&usage_route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(usage["policy"]["dailyLimit"],Value::Null);
        assert_eq!(usage["remaining"],Value::Null);
        assert_eq!(usage["used"],0);
        let saved = configure(&client,&origin,&admin_token,viewer.profile_id,false,Some(3)).await;
        let policy_route = format!("{origin}/api/v1/profiles/{}/request-policy",viewer.profile_id);
        assert_eq!(client.put(&policy_route).bearer_auth(&admin_token).json(&json!({"revision":1,"autoApprove":false,"dailyLimit":9})).send().await.unwrap().status(),409);
        assert_eq!(client.get(&policy_route).bearer_auth(&viewer_token).send().await.unwrap().status(),403);
        for limit in [-1,10001] {
            assert_eq!(client.put(&policy_route).bearer_auth(&admin_token).json(&json!({"revision":saved["revision"],"autoApprove":false,"dailyLimit":limit})).send().await.unwrap().status(),400);
        }
        assert_eq!(client.get(format!("{origin}/api/v1/profiles/{}/request-policy",Uuid::new_v4())).bearer_auth(&admin_token).send().await.unwrap().status(),404);
        let attempts = (0..8).map(|index| client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":format!("Concurrent quota {index}")})).send());
        let mut accepted = Vec::new();
        let mut rejected = 0;
        for response in join_all(attempts).await {
            let response = response.unwrap();
            match response.status().as_u16() {
                200 => accepted.push(response.json::<Value>().await.unwrap()),
                429 => {let error:Value = response.json().await.unwrap();assert_eq!(error["reason"],"request_quota_reached");rejected+=1;},
                status => panic!("Unexpected quota status: {status}"),
            }
        }
        assert_eq!(accepted.len(),3);
        assert_eq!(rejected,5);
        let usage:Value = client.get(&usage_route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(usage["used"],3);
        assert_eq!(usage["remaining"],0);
        assert!(usage["nextAvailableAt"].is_string());
        let request = accepted[0]["id"].as_str().unwrap();
        let title:String = sqlx::query_scalar("SELECT title FROM requests WHERE id=$1").bind(request.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        let duplicate:Value = client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":title})).send().await.unwrap().json().await.unwrap();
        assert_eq!(duplicate["id"],request);
        let joined:Value = client.post(&route).bearer_auth(&other_token).json(&json!({"kind":"movie","title":title})).send().await.unwrap().json().await.unwrap();
        assert_eq!(joined["id"],request);
        let other_usage:Value = client.get(&usage_route).bearer_auth(&other_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(other_usage["used"],1);
        assert_eq!(client.patch(format!("{route}/{request}")).bearer_auth(&viewer_token).json(&json!({"status":"cancelled"})).send().await.unwrap().status(),204);
        let returned = client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":title})).send().await.unwrap();
        assert_eq!(returned.status(),200);
        assert_eq!(client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":"New after withdrawal"})).send().await.unwrap().status(),429);
        let cancelled = accepted[1]["id"].as_str().unwrap();
        assert_eq!(client.patch(format!("{route}/{cancelled}")).bearer_auth(&viewer_token).json(&json!({"status":"cancelled"})).send().await.unwrap().status(),204);
        assert_eq!(client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":"New after cancellation"})).send().await.unwrap().status(),429);
        let usage:Value = client.get(&usage_route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(usage["used"],3);
        configure(&client,&origin,&admin_token,viewer.profile_id,false,Some(0)).await;
        assert_eq!(client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":"Blocked"})).send().await.unwrap().status(),429);
        configure(&client,&origin,&admin_token,viewer.profile_id,false,Some(2)).await;
        let charged:Vec<Uuid> = accepted.iter().map(|request|request["id"].as_str().unwrap().parse().unwrap()).collect();
        sqlx::query("UPDATE request_quota_usage SET used_at=clock_timestamp()-interval '1 hour'*array_position($2::uuid[],request_id) WHERE profile_id=$1")
            .bind(viewer.profile_id).bind(charged).execute(&state.db).await.unwrap();
        let expected:chrono::DateTime<chrono::Utc> = sqlx::query_scalar("SELECT used_at+interval '24 hours' FROM request_quota_usage WHERE profile_id=$1 ORDER BY used_at DESC OFFSET 1 LIMIT 1")
            .bind(viewer.profile_id).fetch_one(&state.db).await.unwrap();
        let tightened:Value = client.get(&usage_route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(tightened["remaining"],0);
        assert_eq!(chrono::DateTime::parse_from_rfc3339(tightened["nextAvailableAt"].as_str().unwrap()).unwrap(),expected);
        sqlx::query("UPDATE request_quota_usage SET used_at=clock_timestamp()-interval '25 hours' WHERE profile_id=$1").bind(viewer.profile_id).execute(&state.db).await.unwrap();
        assert_eq!(client.post(&route).bearer_auth(&viewer_token).json(&json!({"kind":"movie","title":"After window expiry"})).send().await.unwrap().status(),200);
        let usage:Value = client.get(&usage_route).bearer_auth(&viewer_token).send().await.unwrap().json().await.unwrap();
        assert_eq!(usage["used"],1);
        assert_eq!(usage["remaining"],1);
        assert_eq!(usage["nextAvailableAt"],Value::Null);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM request_quota_usage WHERE profile_id=$1").bind(viewer.profile_id).fetch_one(&state.db).await.unwrap(),1);
        assert_eq!(other.profile_id,other_usage["policy"]["profileId"].as_str().unwrap().parse::<Uuid>().unwrap());
        verify_profile_directory(&state,&client,&origin,&admin_token,&admin,&viewer_token).await;
        verify_private_scope(&state,&client,&origin,&admin_token,&admin).await;
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

async fn verify_profile_directory(
    state: &AppState,
    client: &Client,
    origin: &str,
    token: &str,
    identity: &Identity,
    viewer: &str,
) {
    for statement in [
        "INSERT INTO users(id) SELECT md5('directory-'||n)::uuid FROM generate_series(0,202) n",
        "INSERT INTO accounts(id) SELECT md5('directory-'||n)::uuid FROM generate_series(0,202) n",
        "INSERT INTO profiles(id,account_id,name) SELECT gen_random_uuid(),md5('directory-'||n)::uuid,CASE WHEN n%2=0 THEN 'Directory duplicate ' ELSE 'DIRECTORY DUPLICATE ' END||lpad((n/2)::text,4,'0') FROM generate_series(0,202) n",
    ] {
        sqlx::query(statement).execute(&state.db).await.unwrap();
    }
    let literal = Uuid::new_v4();
    let literal_account = Uuid::new_v4();
    for statement in [
        "INSERT INTO users(id) VALUES($1)",
        "INSERT INTO accounts(id) VALUES($1)",
    ] {
        sqlx::query(statement)
            .bind(literal_account)
            .execute(&state.db)
            .await
            .unwrap();
    }
    sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,$3)")
        .bind(literal)
        .bind(literal_account)
        .bind("Directory literal %_\\ α")
        .execute(&state.db)
        .await
        .unwrap();
    let route = format!("{origin}/api/v1/profiles");
    assert_eq!(
        client
            .get(&route)
            .bearer_auth(viewer)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let first: Value = client
        .get(&route)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(first["items"].as_array().unwrap().len(), 50);
    assert!(first["items"][0].get("account_name").is_some());
    assert!(first["items"][0].get("daily_limit").is_none());
    let cursor = first["nextCursor"].as_str().unwrap();
    let (second_token, _) = auth::new_session(
        state,
        identity.account_id,
        identity.profile_id,
        "Another administrator device",
        false,
    )
    .await
    .unwrap();
    assert_eq!(
        client
            .get(&route)
            .bearer_auth(&second_token)
            .query(&[("cursor", cursor)])
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    assert_eq!(
        client
            .get(&route)
            .bearer_auth(token)
            .query(&[("cursor", cursor), ("query", "changed")])
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    assert_eq!(
        client
            .get(&route)
            .bearer_auth(token)
            .query(&[("cursor", format!("{cursor}x"))])
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    for limit in [0, 101] {
        assert_eq!(
            client
                .get(&route)
                .bearer_auth(token)
                .query(&[("limit", limit)])
                .send()
                .await
                .unwrap()
                .status(),
            400
        );
    }
    let found: Value = client
        .get(&route)
        .bearer_auth(token)
        .query(&[("query", "%_\\")])
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(found["items"].as_array().unwrap().len(), 1);
    assert_eq!(found["items"][0]["id"], literal.to_string());
    let anchor = first["items"][49]["id"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    assert_ne!(anchor, identity.profile_id);
    sqlx::query("DELETE FROM profiles WHERE id=$1")
        .bind(anchor)
        .execute(&state.db)
        .await
        .unwrap();
    let continued = client
        .get(&route)
        .bearer_auth(token)
        .query(&[("cursor", cursor)])
        .send()
        .await
        .unwrap();
    assert_eq!(continued.status(), 200);
    let expected:Vec<Uuid>=sqlx::query_scalar("SELECT p.id FROM profiles p JOIN users u ON u.id=p.account_id ORDER BY lower(COALESCE(u.email,p.name)),lower(p.name),p.id").fetch_all(&state.db).await.unwrap();
    let mut actual = Vec::new();
    let mut cursor = None::<String>;
    for _ in 0..10 {
        let mut page = client
            .get(&route)
            .bearer_auth(token)
            .query(&[("limit", "100")]);
        if let Some(cursor) = &cursor {
            page = page.query(&[("cursor", cursor)]);
        }
        let page = page.send().await.unwrap();
        assert_eq!(page.status(), 200);
        let page: Value = page.json().await.unwrap();
        assert!(page["items"].as_array().unwrap().len() <= 100);
        actual.extend(
            page["items"]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| row["id"].as_str().unwrap().parse::<Uuid>().unwrap()),
        );
        cursor = page["nextCursor"].as_str().map(str::to_owned);
        if cursor.is_none() {
            break;
        }
    }
    assert!(cursor.is_none());
    assert_eq!(actual, expected);
    assert_eq!(actual.len(), 206);
}

async fn verify_private_scope(
    state: &AppState,
    client: &Client,
    origin: &str,
    token: &str,
    identity: &Identity,
) {
    let route = format!("{origin}/api/v1/requests");
    sqlx::query(
        "UPDATE sessions SET unlocked_until=clock_timestamp()+interval '1 hour' WHERE id=$1",
    )
    .bind(identity.session_id)
    .execute(&state.db)
    .await
    .unwrap();
    configure(client, origin, token, identity.profile_id, false, Some(0)).await;
    configure(client, origin, token, identity.profile_id, true, Some(2)).await;
    assert_eq!(
        client
            .post(&route)
            .bearer_auth(token)
            .json(&json!({"kind":"movie","title":"Public blocked"}))
            .send()
            .await
            .unwrap()
            .status(),
        429
    );
    assert_eq!(
        client
            .post(&route)
            .bearer_auth(token)
            .json(&json!({"kind":"adult","protected":true,"title":"Private quota fixture"}))
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let public: Value = client
        .get(format!("{route}/quota"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let private: Value = client
        .get(format!("{route}/quota?protected=true"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(public["used"], 0);
    assert_eq!(private["used"], 1);
    assert_eq!(private["remaining"], 1);
    verify_managed_private_scope(state, client, origin, token, identity).await;
    let mut blocker = state.db.begin().await.unwrap();
    let backend: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
        .fetch_one(&mut *blocker)
        .await
        .unwrap();
    sqlx::query(
        "SELECT profile_id FROM request_policies WHERE profile_id=$1 AND protected FOR UPDATE",
    )
    .bind(identity.profile_id)
    .execute(&mut *blocker)
    .await
    .unwrap();
    let expires:chrono::DateTime<chrono::Utc> = sqlx::query_scalar("UPDATE sessions SET unlocked_until=clock_timestamp()+interval '5 seconds' WHERE id=$1 RETURNING unlocked_until").bind(identity.session_id).fetch_one(&state.db).await.unwrap();
    let pending = client
        .post(&route)
        .bearer_auth(token)
        .json(&json!({"kind":"adult","protected":true,"title":"Expired during quota wait"}))
        .send();
    let pending = tokio::spawn(pending);
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        let waiting: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))",
        )
        .bind(backend)
        .fetch_one(&state.db)
        .await
        .unwrap();
        if waiting {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "The private request never waited for its quota lock"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    loop {
        let expired: bool = sqlx::query_scalar("SELECT clock_timestamp()>=$1")
            .bind(expires)
            .fetch_one(&state.db)
            .await
            .unwrap();
        if expired {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "The private lease did not expire"
        );
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    blocker.rollback().await.unwrap();
    assert_eq!(pending.await.unwrap().unwrap().status(), 404);
    assert_eq!(
        client
            .get(format!("{route}/quota?protected=true"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    let public: Value = client
        .get(format!("{route}/quota"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(public["used"], 0);
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM requests WHERE title='Expired during quota wait'"
        )
        .fetch_one(&state.db)
        .await
        .unwrap(),
        0
    );
}

async fn verify_managed_private_scope(
    state: &AppState,
    client: &Client,
    origin: &str,
    token: &str,
    administrator: &Identity,
) {
    let (member_token, member) = create_user(state, "managed-private-quota", false).await;
    let policy_route = format!(
        "{origin}/api/v1/profiles/{}/request-policy?protected=true",
        member.profile_id
    );
    let private_usage = format!("{origin}/api/v1/requests/quota?protected=true");
    let requests = format!("{origin}/api/v1/requests");
    let saved = configure(client, origin, token, member.profile_id, true, Some(1)).await;
    configure(client, origin, token, member.profile_id, false, Some(0)).await;
    assert_eq!(
        client
            .get(&policy_route)
            .bearer_auth(&member_token)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        client
            .get(&private_usage)
            .bearer_auth(&member_token)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    sqlx::query(
        "UPDATE sessions SET unlocked_until=clock_timestamp()+interval '1 hour' WHERE id=$1",
    )
    .bind(member.session_id)
    .execute(&state.db)
    .await
    .unwrap();
    assert_eq!(
        client
            .post(&requests)
            .bearer_auth(&member_token)
            .json(&json!({"kind":"adult","protected":true,"title":"Managed private quota request"}))
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let rejected = client
        .post(&requests)
        .bearer_auth(&member_token)
        .json(&json!({"kind":"adult","protected":true,"title":"Managed private excess"}))
        .send()
        .await
        .unwrap();
    assert_eq!(rejected.status(), 429);
    assert_eq!(
        rejected.json::<Value>().await.unwrap()["reason"],
        "request_quota_reached"
    );
    assert_eq!(
        client
            .post(&requests)
            .bearer_auth(&member_token)
            .json(&json!({"kind":"movie","title":"Managed ordinary excess"}))
            .send()
            .await
            .unwrap()
            .status(),
        429
    );
    let usage: Value = client
        .get(&private_usage)
        .bearer_auth(&member_token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(usage["used"], 1);
    assert_eq!(usage["remaining"], 0);
    assert_eq!(usage["policy"]["profileId"], member.profile_id.to_string());
    let inspected: Value = client
        .get(&policy_route)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(inspected, saved);
    let keys: std::collections::BTreeSet<_> = inspected
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(
        keys,
        std::collections::BTreeSet::from([
            "auto_approve",
            "daily_limit",
            "profile_id",
            "protected",
            "revision"
        ])
    );
    let own: Value = client
        .get(&private_usage)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        own["policy"]["profileId"],
        administrator.profile_id.to_string()
    );
    assert_eq!(own["used"], 1);
    assert_eq!(
        client
            .get(&private_usage)
            .query(&[("profile_id", member.profile_id)])
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    let visible: Vec<Value> = client
        .get(&requests)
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
    assert!(
        !visible
            .iter()
            .any(|request| request["title"] == "Managed private quota request")
    );
    sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
        .bind(administrator.session_id)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        client
            .get(&policy_route)
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        client
            .put(&policy_route)
            .bearer_auth(token)
            .json(&json!({"revision":saved["revision"],"autoApprove":false,"dailyLimit":9}))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    sqlx::query(
        "UPDATE sessions SET unlocked_until=clock_timestamp()+interval '1 hour' WHERE id=$1",
    )
    .bind(administrator.session_id)
    .execute(&state.db)
    .await
    .unwrap();
    let unchanged: Value = client
        .get(&policy_route)
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(unchanged, saved);
}
