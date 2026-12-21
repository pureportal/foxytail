use super::fixture::{Actor, Fixture};
use reqwest::Method;
use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedReceiver;
use uuid::Uuid;

pub(super) async fn exercise(
    fixture: &Fixture,
    owner: &Actor,
    enrollment: &Value,
    reports: &mut UnboundedReceiver<(String, Value)>,
) {
    let db = &fixture.state.db;
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'sabnzbd','Private downloader','https://private.example','private-key')")
        .bind(integration).execute(db).await.unwrap();
    let mut request_ids = Vec::new();
    for (status, remote, request_status) in [
        ("needs_attention", "Failed", "needs_attention"),
        ("needs_attention", "Completed", "needs_attention"),
        ("paused", "Paused", "downloading"),
        ("queued", "Queued", "submitted"),
        ("downloading", "Downloading", "downloading"),
        ("post_processing", "Repairing", "downloading"),
        ("importing", "Completed", "importing"),
        ("missing", "Deleted", "needs_attention"),
        ("needs_attention", "Failed", "cancelled"),
        ("needs_attention", "Failed", "available"),
    ] {
        let request = Uuid::new_v4();
        request_ids.push(request);
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Private movie title',$3)")
            .bind(request).bind(owner.profile).bind(request_status).execute(db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status,details,last_seen_at) VALUES($1,$2,$3,$1::text,$4,$5,now()-interval '6 minutes')")
            .bind(Uuid::new_v4()).bind(request).bind(integration).bind(status)
            .bind(json!({"status":remote,"error":"private error /media/secret-file"})).execute(db).await.unwrap();
    }
    for (reason, age) in [
        ("download_completed", 1),
        ("download_failed", 1),
        ("download_failed", 25),
    ] {
        sqlx::query("INSERT INTO request_history(request_id,status,reason,created_at) VALUES($1,'needs_attention',$2,now()-make_interval(hours=>$3))")
            .bind(request_ids[0]).bind(reason).bind(age).execute(db).await.unwrap();
    }
    let mut job_ids = Vec::new();
    for (kind, state, age, error) in [
        ("scan", "failed", 1, true),
        ("transcode", "failed", 1, true),
        ("scan", "queued", 11, false),
        ("scan", "running", 11, false),
        ("reconcile", "queued", 0, true),
    ] {
        let id = Uuid::new_v4();
        job_ids.push(id);
        sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,available_at,lease_until,error_code) VALUES($1,$2,$3,$1::text,$4,now()-make_interval(mins=>$5),now()-interval '2 minutes',$6)")
            .bind(id).bind(kind).bind(json!({"integration_id":integration})).bind(state).bind(age)
            .bind(if error { Some("private error details") } else { None }).execute(db).await.unwrap();
    }
    let library = Uuid::new_v4();
    sqlx::query("INSERT INTO libraries(id,name) VALUES($1,'Private library')")
        .bind(library)
        .execute(db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title) VALUES($1,$2,'movie','Private movie','private movie')").bind(Uuid::new_v4()).bind(library).execute(db).await.unwrap();
    sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) VALUES($1,$2,'series','Private series','private series','series')").bind(Uuid::new_v4()).bind(library).execute(db).await.unwrap();
    sqlx::query("INSERT INTO library_folders(id,library_id,kind,path,section,root,available) VALUES($1,$2,'movie','/private/library','movies/tv','/private/library',false)")
        .bind(Uuid::new_v4()).bind(library).execute(db).await.unwrap();
    let (path, report) = send(fixture, owner, enrollment, reports).await;
    assert!(path.ends_with("/fail"));
    let metrics = &report["metadata"];
    for (key, count) in [
        ("downloadsQueued", 1),
        ("downloadsActive", 1),
        ("downloadsPaused", 1),
        ("downloadsProcessing", 1),
        ("downloadsFailed", 1),
        ("downloadsAttention", 2),
        ("downloadsMissing", 1),
        ("downloadsStale", 3),
        ("importsPending", 1),
        ("importsAttention", 1),
        ("downloadCompletions24h", 1),
        ("downloadFailures24h", 1),
        ("jobsFailed", 2),
        ("jobsStalled", 2),
        ("jobsRunning", 1),
        ("jobsRetrying", 1),
        ("scansFailed", 1),
        ("transcodesFailed", 1),
        ("downloaderSyncFailures", 1),
        ("libraryFoldersUnavailable", 1),
    ] {
        assert_eq!(metrics[key], count, "{key}");
    }
    assert!(metrics["jobsQueued"].as_i64().unwrap() >= 2);
    assert!(
        report["message"]
            .as_str()
            .unwrap()
            .contains("Failed downloads")
    );
    assert!(report["message"].as_str().unwrap().len() <= 500);
    assert!(metrics.as_object().unwrap().len() <= 64);
    assert_eq!(metrics["movies"], 1);
    assert_eq!(metrics["series"], 1);
    assert_eq!(metrics["animeSeries"], 0);
    assert!(
        metrics
            .as_object()
            .unwrap()
            .values()
            .all(|v| v.is_boolean() || v.is_number() || v.is_string())
    );
    assert!(!report.to_string().to_lowercase().contains("private"));
    for selected in [vec!["movies"], vec![]] {
        assert_eq!(
            fixture
                .request(
                    Method::PATCH,
                    "/api/v1/settings/mimorii",
                    Some(&owner.token),
                    json!({"enabled":true,"reportProblems":true,"metrics":selected})
                )
                .await
                .status(),
            200
        );
        let (path, filtered) = reports.recv().await.unwrap();
        assert!(!path.ends_with("/fail"));
        assert!(filtered.get("message").is_none());
        assert_eq!(
            filtered["metadata"],
            if selected.is_empty() {
                json!({})
            } else {
                json!({"movies":1})
            }
        );
    }
    assert_eq!(
        fixture
            .request(
                Method::PATCH,
                "/api/v1/settings/mimorii",
                Some(&owner.token),
                json!({"enabled":false,"reportProblems":false,"metrics":["movies"]})
            )
            .await
            .status(),
        200
    );
    assert!(reports.try_recv().is_err());
    let due: bool = sqlx::query_scalar("SELECT next_report_at<=now() FROM mimorii_connection")
        .fetch_one(db)
        .await
        .unwrap();
    assert!(!due);
    assert_eq!(
        fixture
            .request(
                Method::PATCH,
                "/api/v1/settings/mimorii",
                Some(&owner.token),
                json!({"enabled":true,"reportProblems":true,"metrics":["unknown"]})
            )
            .await
            .status(),
        422
    );

    sqlx::query("UPDATE requests SET status='cancelled' WHERE id=ANY($1)")
        .bind(&request_ids)
        .execute(db)
        .await
        .unwrap();
    sqlx::query("UPDATE jobs SET state='done',error_code=NULL WHERE id=ANY($1)")
        .bind(&job_ids)
        .execute(db)
        .await
        .unwrap();
    sqlx::query("UPDATE library_folders SET available=true WHERE library_id=$1")
        .bind(library)
        .execute(db)
        .await
        .unwrap();
    let (path, recovered) = send(fixture, owner, enrollment, reports).await;
    assert!(!path.ends_with("/fail"));
    assert_eq!(recovered["metadata"]["downloadFailures24h"], 1);
    assert_eq!(recovered["metadata"]["downloadsFailed"], 0);

    sqlx::query("ALTER TABLE acquisitions RENAME TO unavailable_acquisitions")
        .execute(db)
        .await
        .unwrap();
    let (path, unavailable) = send(fixture, owner, enrollment, reports).await;
    assert!(path.ends_with("/fail"));
    assert!(unavailable["metadata"]["downloadsActive"].is_null());
    sqlx::query("ALTER TABLE unavailable_acquisitions RENAME TO acquisitions")
        .execute(db)
        .await
        .unwrap();
}

async fn send(
    fixture: &Fixture,
    owner: &Actor,
    enrollment: &Value,
    reports: &mut UnboundedReceiver<(String, Value)>,
) -> (String, Value) {
    assert_eq!(
        fixture
            .request(
                Method::PUT,
                "/api/v1/settings/mimorii",
                Some(&owner.token),
                enrollment.clone()
            )
            .await
            .status(),
        200
    );
    reports.recv().await.unwrap()
}
