use crate::job_dispatch;

use super::support;
use media_server::{AppState, jobs};
use serde_json::{Value, json};
use uuid::Uuid;

async fn clean(state: &AppState) {
    jobs::enqueue(
        state,
        "release_history_maintenance",
        json!({}),
        "release_history:maintenance".into(),
    )
    .await
    .unwrap();
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind='release_history_maintenance' THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
        .execute(&state.db).await.unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    let outcome: (String, Option<String>) = sqlx::query_as(
        "SELECT state,error_code FROM jobs WHERE kind='release_history_maintenance'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(outcome, ("queued".into(), None));
}

async fn count(state: &AppState, search: Uuid) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM release_candidates WHERE search_id=$1")
        .bind(search)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

fn search_id(result: &Value) -> Uuid {
    assert_eq!(result["state"], "ready", "{result}");
    result["result"]["search"]["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

#[test]
fn invalid_release_history_retention_refuses_startup() {
    for days in ["0", "3651", "-1", "4294967296", "invalid", ""] {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
            .args(["admin", "diagnose"])
            .env("MEDIA_RELEASE_HISTORY_DAYS", days)
            .output()
            .unwrap();
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stderr).contains("MEDIA_RELEASE_HISTORY_DAYS"));
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and actual release-search operations"]
async fn retention_drains_bounded_batches_preserving_recent_results_and_acquisition_evidence() {
    support::run(|fixture| async move {
        let old = fixture.search().await;
        let old_search = search_id(&old);
        let fresh = search_id(&fixture.search().await);
        let candidates: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM release_candidates WHERE search_id=$1 ORDER BY id LIMIT 2",
        )
        .bind(old_search)
        .fetch_all(&fixture.state.db)
        .await
        .unwrap();
        sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) SELECT gen_random_uuid(),search_id,'retention-'||n,release,assessment FROM (SELECT * FROM release_candidates WHERE search_id=$1 LIMIT 1) c CROSS JOIN generate_series(1,600) n")
            .bind(old_search).execute(&fixture.state.db).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,managed) VALUES($1,'Retention music',true) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path) SELECT gen_random_uuid(),id,'music','/retention/music' FROM library")
            .bind(library).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status,release_id) VALUES($1,$2,$3,'retention-manual-evidence','cancelled',$4)")
            .bind(Uuid::new_v4()).bind(fixture.request).bind(fixture.indexer).bind(candidates[0]).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO automatic_acquisitions(id,request_id,generation,profile_id,indexer_id,release_id,guid_hash,downloader_id,downloader_signature,library_id,category,state) VALUES($1,$2,$3,$4,$5,$6,repeat('a',64),$5,repeat('b',64),$7,'','dispatched')")
            .bind(Uuid::new_v4()).bind(fixture.request).bind(Uuid::new_v4()).bind(fixture.profile).bind(fixture.indexer).bind(candidates[1]).bind(library).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE release_searches SET created_at=now()-interval '31 days' WHERE id=$1")
            .bind(old_search).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE provider_operations SET created_at=now()-interval '31 days',expires_at=now()-interval '30 days' WHERE id=$1")
            .bind(old["id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&fixture.state.db).await.unwrap();
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, old_search).await, 200);
        assert_eq!(count(&fixture.state, fresh).await, 100);
        let operations: i64 = sqlx::query_scalar("SELECT count(*) FROM provider_operations WHERE id=$1")
            .bind(old["id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(operations, 0);
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, old_search).await, 2);
        let retained: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM release_candidates WHERE search_id=$1 ORDER BY id")
            .bind(old_search).fetch_all(&fixture.state.db).await.unwrap();
        assert_eq!(retained, candidates);
        let page = fixture.page(&format!("?search_id={fresh}&limit=50")).await;
        assert_eq!(page["items"].as_array().unwrap().len(), 50);
        assert_eq!(page["search"]["loaded"], 100);
        let mut longer = fixture.state.clone();
        let mut config = (*longer.config).clone();
        config.release_history_days = 60;
        longer.config = std::sync::Arc::new(config);
        sqlx::query("UPDATE release_searches SET created_at=now()-interval '31 days' WHERE id=$1")
            .bind(fresh).execute(&fixture.state.db).await.unwrap();
        clean(&longer).await;
        assert_eq!(count(&fixture.state, fresh).await, 100);
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, fresh).await, 0);
        let searches: i64 = sqlx::query_scalar("SELECT count(*) FROM release_searches")
            .fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(searches, 1);
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, old_search).await, 2);
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, live queued continuation and concurrent row locks"]
async fn retention_defers_active_operations_and_skips_locked_candidates_before_recovering() {
    support::run(|fixture| async move {
        let search = search_id(&fixture.search().await);
        let pending: Value = fixture
            .next(&search.to_string(), 100)
            .await
            .json()
            .await
            .unwrap();
        sqlx::query("UPDATE release_searches SET created_at=now()-interval '31 days' WHERE id=$1")
            .bind(search)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, search).await, 100);
        let cancelled = fixture
            .call(
                reqwest::Method::DELETE,
                &format!("/provider-operations/{}", pending["id"].as_str().unwrap()),
                Value::Null,
            )
            .await;
        assert_eq!(cancelled.status(), 204);
        let mut locked = fixture.state.db.begin().await.unwrap();
        let held: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM release_candidates WHERE search_id=$1 ORDER BY id LIMIT 25 FOR UPDATE",
        )
        .bind(search)
        .fetch_all(&mut *locked)
        .await
        .unwrap();
        tokio::time::timeout(std::time::Duration::from_secs(10), clean(&fixture.state))
            .await
            .unwrap();
        assert_eq!(count(&fixture.state, search).await, held.len() as i64);
        locked.rollback().await.unwrap();
        clean(&fixture.state).await;
        assert_eq!(count(&fixture.state, search).await, 0);
        let searches: i64 = sqlx::query_scalar("SELECT count(*) FROM release_searches WHERE id=$1")
            .bind(search)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(searches, 0);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis with expired operations, row locks and an abandoned job lease"]
async fn retention_bounds_empty_searches_and_operation_expiry_and_recovers_an_exhausted_lease() {
    support::run(|fixture| async move {
        let result = fixture.search().await;
        let search = search_id(&result);
        let operation = result["id"].as_str().unwrap().parse::<Uuid>().unwrap();
        sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total,created_at) SELECT gen_random_uuid(),request_id,indexer_id,profile_id,policy,0,now()-interval '31 days' FROM release_searches CROSS JOIN generate_series(1,55) WHERE id=$1")
            .bind(search).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO provider_operations(id,profile_id,session_id,integration_id,operation,payload,state,result,expires_at,source_fingerprint,configuration_signature,request_id) SELECT gen_random_uuid(),profile_id,session_id,integration_id,operation,payload,state,result,now()-interval '1 hour',source_fingerprint,configuration_signature,request_id FROM provider_operations CROSS JOIN generate_series(1,205) WHERE id=$1")
            .bind(operation).execute(&fixture.state.db).await.unwrap();
        let mut held = fixture.state.db.begin().await.unwrap();
        let locked: Uuid = sqlx::query_scalar("SELECT id FROM provider_operations WHERE expires_at<now() ORDER BY id LIMIT 1 FOR UPDATE")
            .fetch_one(&mut *held).await.unwrap();
        clean(&fixture.state).await;
        let remaining: (i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM release_searches),(SELECT count(*) FROM provider_operations WHERE expires_at<now())")
            .fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(remaining, (6, 5));
        clean(&fixture.state).await;
        let remaining: (i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM release_searches),(SELECT count(*) FROM provider_operations WHERE expires_at<now())")
            .fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(remaining, (1, 1));
        held.rollback().await.unwrap();
        sqlx::query("UPDATE jobs SET state='running',attempts=9,lease_owner=gen_random_uuid(),lease_until=now()-interval '1 minute' WHERE kind='release_history_maintenance'")
            .execute(&fixture.state.db).await.unwrap();
        clean(&fixture.state).await;
        let expired: i64 = sqlx::query_scalar("SELECT count(*) FROM provider_operations WHERE id=$1")
            .bind(locked).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(expired, 0);
        assert_eq!(count(&fixture.state, search).await, 100);
        let original: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM provider_operations WHERE id=$1)")
            .bind(operation).fetch_one(&fixture.state.db).await.unwrap();
        assert!(original);
    }).await;
}
