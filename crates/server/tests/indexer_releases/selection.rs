use crate::job_dispatch;

use super::{Fixture, downloader, indexer, server};
use axum::routing::{get, post};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::sync::{Notify, RwLock};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab retrieval races"]
async fn selected_releases_recheck_request_indexer_and_downloader_before_external_submission() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("selection_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Release selection password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, identity) = auth::new_session(
        &state,
        sqlx::query_scalar("SELECT account_id FROM profiles WHERE id=$1")
            .bind(profile)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        profile,
        "Selection test",
        false,
    )
    .await
    .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let fixture = Fixture {
        mode: Arc::new(RwLock::new("normal".into())),
        grabs: Arc::new(AtomicUsize::new(0)),
        submissions: Arc::new(AtomicUsize::new(0)),
        searches: Arc::new(AtomicUsize::new(0)),
        started: Arc::new(Notify::new()),
        resume: Arc::new(Notify::new()),
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let provider_origin = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .route("/downloader/api", post(downloader))
        .with_state(fixture.clone());
    let providers = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let verification = async {
        let client = Client::new();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        let created:Value=call(Method::POST,"/integrations".into(),json!({"kind":"newznab","name":"Indexer","base_url":format!("{provider_origin}/indexer"),"secret":"indexer-secret"})).await.unwrap().json().await.unwrap();
        let indexer: Uuid = created["id"].as_str().unwrap().parse().unwrap();
        let incoming = directory.path().join("incoming");
        let root = directory.path().join("music");
        tokio::fs::create_dir_all(&incoming).await.unwrap();
        tokio::fs::create_dir_all(&root).await.unwrap();
        let created:Value=call(Method::POST,"/integrations".into(),json!({"kind":"sabnzbd","name":"Downloader","base_url":format!("{provider_origin}/downloader"),"secret":"downloader-secret","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}})).await.unwrap().json().await.unwrap();
        let downloader: Uuid = created["id"].as_str().unwrap().parse().unwrap();
        let downloader_options: Value =
            sqlx::query_scalar("SELECT options FROM integrations WHERE id=$1")
                .bind(downloader)
                .fetch_one(&state.db)
                .await
                .unwrap();
        let library = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Music","managed":true,"folders":[{"kind":"music","path":root}]}),
        )
        .await
        .unwrap();
        assert_eq!(library.status(), 200);
        let created: Value = call(
            Method::POST,
            "/requests".into(),
            json!({"kind":"music","title":"Test Album"}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        let request: Uuid = created["id"].as_str().unwrap().parse().unwrap();
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&state.db)
            .await
            .unwrap();
        let accepted = call(
            Method::POST,
            format!("/requests/{request}/release-search"),
            json!({"indexer_id":indexer,"policy":{"format":"flac"}}),
        )
        .await
        .unwrap();
        assert_eq!(accepted.status(), 202);
        let operation: Value = accepted.json().await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let operation: Value = call(
            Method::GET,
            format!("/provider-operations/{}", operation["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(operation["state"], "ready", "{operation}");
        let release = operation["result"]["search"]["candidates"][0]["id"]
            .as_str()
            .unwrap();
        let path = format!("/requests/{request}/releases/{release}/submit");
        let selection = json!({"downloader_id":downloader});
        let (saved_origin, saved_secret, saved_options): (String, String, Value) = sqlx::query_as(
            "SELECT base_url,encrypted_secret,options FROM integrations WHERE id=$1",
        )
        .bind(indexer)
        .fetch_one(&state.db)
        .await
        .unwrap();
        let (configuration,source):(String,String)=sqlx::query_as("SELECT configuration_signature,request_fingerprint FROM release_searches WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
        for change in [
            "indexer_options",
            "indexer_secret",
            "indexer_origin",
            "request_title",
            "request_scope",
            "request_metadata",
            "unbound",
        ] {
            let mut tx = state.db.begin().await.unwrap();
            match change {
                "indexer_options" => {
                    sqlx::query("UPDATE integrations SET options='{\"changed\":true}' WHERE id=$1")
                        .bind(indexer)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                }
                "indexer_secret" => {
                    sqlx::query("UPDATE integrations SET encrypted_secret='changed' WHERE id=$1")
                        .bind(indexer)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                }
                "indexer_origin" => {
                    sqlx::query(
                        "UPDATE integrations SET base_url='http://169.254.169.254' WHERE id=$1",
                    )
                    .bind(indexer)
                    .execute(&mut *tx)
                    .await
                    .unwrap();
                }
                "request_title" => {
                    sqlx::query("UPDATE requests SET title='Changed album' WHERE id=$1")
                        .bind(request)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                }
                "request_scope" => {
                    sqlx::query("UPDATE requests SET scope='{\"type\":\"season\",\"season\":1}' WHERE id=$1").bind(request).execute(&mut *tx).await.unwrap();
                }
                "request_metadata" => {
                    sqlx::query("UPDATE requests SET source_metadata=$2 WHERE id=$1").bind(request).bind(json!({"provider":"musicbrainz","reference":{"entity":"release","id":Uuid::new_v4(),"locale":"en"},"fields":{"title":"Test Album"},"external_ids":{},"fetched_at":chrono::Utc::now(),"attribution":"MusicBrainz"})).execute(&mut *tx).await.unwrap();
                }
                "unbound" => {
                    sqlx::query("UPDATE release_searches SET configuration_signature=NULL,request_fingerprint=NULL WHERE request_id=$1").bind(request).execute(&mut *tx).await.unwrap();
                }
                _ => unreachable!(),
            }
            tx.commit().await.unwrap();
            let response = call(Method::POST, path.clone(), selection.clone())
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                409,
                "{change}: {}",
                response.text().await.unwrap()
            );
            assert_eq!(fixture.grabs.load(Ordering::SeqCst), 0, "{change}");
            assert_eq!(fixture.submissions.load(Ordering::SeqCst), 0, "{change}");
            sqlx::query(
                "UPDATE integrations SET base_url=$2,encrypted_secret=$3,options=$4 WHERE id=$1",
            )
            .bind(indexer)
            .bind(&saved_origin)
            .bind(&saved_secret)
            .bind(&saved_options)
            .execute(&state.db)
            .await
            .unwrap();
            sqlx::query("UPDATE requests SET title='Test Album',scope='{\"type\":\"title\"}',source_metadata=NULL WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE release_searches SET configuration_signature=$2,request_fingerprint=$3 WHERE request_id=$1").bind(request).bind(&configuration).bind(&source).execute(&state.db).await.unwrap();
        }
        for change in [
            "configuration",
            "request",
            "downloader",
            "revoked",
            "protected",
            "cancelled",
        ] {
            *fixture.mode.write().await = "pause-get".into();
            let queued = call(Method::POST, path.clone(), selection.clone())
                .await
                .unwrap();
            assert_eq!(queued.status(), 202);
            let queued: Value = queued.json().await.unwrap();
            let operation: Uuid = queued["id"].as_str().unwrap().parse().unwrap();
            let detail: Value = call(Method::GET, format!("/requests/{request}"), Value::Null)
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(detail["request"]["submission_pending"], true);
            assert_eq!(
                detail["request"]["submission_operation_id"],
                operation.to_string()
            );
            let (other_session, _) = auth::new_session(
                &state,
                identity.account_id,
                identity.profile_id,
                "Another browser",
                false,
            )
            .await
            .unwrap();
            let detail: Value = client
                .get(format!("{origin}/api/v1/requests/{request}"))
                .bearer_auth(other_session)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(detail["request"]["submission_pending"], true);
            assert!(detail["request"]["submission_operation_id"].is_null());
            let worker_state = state.clone();
            let pending =
                tokio::spawn(async move { job_dispatch::run_next(&worker_state).await.unwrap() });
            tokio::time::timeout(Duration::from_secs(10), fixture.started.notified())
                .await
                .unwrap();
            match change {
                "configuration" => {
                    sqlx::query("UPDATE integrations SET options='{\"changed\":true}' WHERE id=$1")
                        .bind(indexer)
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
                "request" => {
                    sqlx::query("UPDATE requests SET title='Changed album' WHERE id=$1")
                        .bind(request)
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
                "downloader" => {
                    sqlx::query(
                        "UPDATE integrations SET options=options||'{\"changed\":true}' WHERE id=$1",
                    )
                    .bind(downloader)
                    .execute(&state.db)
                    .await
                    .unwrap();
                }
                "revoked" => {
                    sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1")
                        .bind(identity.session_id)
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
                "protected" => {
                    sqlx::query("UPDATE requests SET protected=true WHERE id=$1")
                        .bind(request)
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
                "cancelled" => {
                    sqlx::query("UPDATE requests SET status='cancelled' WHERE id=$1")
                        .bind(request)
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
                _ => unreachable!(),
            }
            fixture.resume.notify_one();
            assert!(
                tokio::time::timeout(Duration::from_secs(10), pending)
                    .await
                    .unwrap()
                    .unwrap()
            );
            fixture.resume.notify_waiters();
            let (status, result): (String, Option<Value>) =
                sqlx::query_as("SELECT state,result FROM provider_operations WHERE id=$1")
                    .bind(operation)
                    .fetch_one(&state.db)
                    .await
                    .unwrap();
            assert!(
                matches!(status.as_str(), "failed" | "cancelled"),
                "{change}: {status}"
            );
            assert!(result.is_none(), "{change}");
            assert_eq!(fixture.submissions.load(Ordering::SeqCst), 0, "{change}");
            assert_eq!(
                sqlx::query_scalar::<_, i64>("SELECT count(*) FROM acquisitions")
                    .fetch_one(&state.db)
                    .await
                    .unwrap(),
                0,
                "{change}"
            );
            sqlx::query("UPDATE integrations SET options=$2 WHERE id=$1")
                .bind(indexer)
                .bind(&saved_options)
                .execute(&state.db)
                .await
                .unwrap();
            sqlx::query("UPDATE integrations SET options=$2 WHERE id=$1")
                .bind(downloader)
                .bind(&downloader_options)
                .execute(&state.db)
                .await
                .unwrap();
            sqlx::query("UPDATE requests SET title='Test Album',protected=false,status='monitoring' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE sessions SET revoked=false WHERE id=$1")
                .bind(identity.session_id)
                .execute(&state.db)
                .await
                .unwrap();
        }
        *fixture.mode.write().await = "normal".into();
        let response = call(Method::POST, path, selection.clone()).await.unwrap();
        assert_eq!(response.status(), 202);
        let operation: Value = response.json().await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let operation: Value = call(
            Method::GET,
            format!("/provider-operations/{}", operation["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(operation["state"], "ready", "{operation}");
        let queued_id: Uuid = operation["result"]["acquisition_id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        assert_eq!(fixture.submissions.load(Ordering::SeqCst), 0);
        sqlx::query("UPDATE integrations SET options='{\"revision\":1}' WHERE id=$1")
            .bind(indexer)
            .execute(&state.db)
            .await
            .unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let blocked: Value = call(
            Method::GET,
            format!("/acquisitions/{queued_id}/submission"),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(blocked["status"], "needs_attention");
        assert_eq!(blocked["error_code"], "release_search_stale");
        assert_eq!(fixture.submissions.load(Ordering::SeqCst), 0);
        sqlx::query("UPDATE integrations SET options=$2 WHERE id=$1")
            .bind(indexer)
            .bind(&saved_options)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            call(
                Method::PATCH,
                format!("/requests/{request}"),
                json!({"status":"monitoring"})
            )
            .await
            .unwrap()
            .status(),
            204
        );
        let response = call(
            Method::POST,
            format!("/requests/{request}/releases/{release}/submit"),
            selection,
        )
        .await
        .unwrap();
        assert_eq!(response.status(), 202);
        let operation: Value = response.json().await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let operation: Value = call(
            Method::GET,
            format!("/provider-operations/{}", operation["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(operation["state"], "ready", "{operation}");
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(fixture.submissions.load(Ordering::SeqCst), 1);
    };
    let outcome = std::panic::AssertUnwindSafe(verification)
        .catch_unwind()
        .await;
    fixture.resume.notify_waiters();
    providers.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
