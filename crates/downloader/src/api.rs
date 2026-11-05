use crate::queue::Store;
use anyhow::{Result, ensure};
use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Form, FromRequest, Multipart, Request, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, sync::Arc};
use subtle::ConstantTimeEq;
use uuid::Uuid;

pub fn router(store: Arc<Store>) -> Router {
    let origins: Vec<axum::http::HeaderValue> = store
        .config
        .indexer_hosts
        .iter()
        .filter_map(|host| format!("https://{host}").parse().ok())
        .collect();
    let cors = tower_http::cors::CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([axum::http::Method::GET, axum::http::Method::POST])
        .allow_headers([axum::http::header::CONTENT_TYPE]);
    Router::new()
        .route("/api", get(handle).post(handle))
        .route("/sabnzbd/api", get(handle).post(handle))
        .route("/health/ready", get(|| async { "ready" }))
        .layer(DefaultBodyLimit::max(
            crate::manifest::MAX_NZB_BYTES + 64 * 1024,
        ))
        .layer(cors)
        .with_state(store)
}

fn same_key(value: &str, expected: &str) -> bool {
    bool::from(Sha256::digest(value.as_bytes()).ct_eq(&Sha256::digest(expected.as_bytes())))
}

async fn handle(State(store): State<Arc<Store>>, request: Request<Body>) -> Response {
    match execute(&store, request).await {
        Ok(value) => Json(value).into_response(),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"status":false,"error":error.to_string()})),
        )
            .into_response(),
    }
}

async fn execute(store: &Arc<Store>, request: Request<Body>) -> Result<Value> {
    let url = reqwest::Url::parse(&format!("http://localhost{}", request.uri()))?;
    let mut parameters: HashMap<String, String> = url
        .query_pairs()
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    let form = request
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("application/x-www-form-urlencoded"));
    let multipart = request
        .headers()
        .get("content-type")
        .and_then(|header| header.to_str().ok())
        .is_some_and(|value| value.starts_with("multipart/form-data"));
    let mut upload = None;
    if multipart {
        let mut fields = Multipart::from_request(request, &())
            .await
            .map_err(|_| anyhow::anyhow!("Invalid multipart upload"))?;
        while let Some(field) = fields
            .next_field()
            .await
            .map_err(|_| anyhow::anyhow!("Invalid multipart field"))?
        {
            let name = field.name().unwrap_or("").to_owned();
            let file = field.file_name().is_some();
            let bytes = field
                .bytes()
                .await
                .map_err(|_| anyhow::anyhow!("Upload exceeds size limit"))?;
            if file && matches!(name.as_str(), "name" | "nzbfile") {
                ensure!(
                    upload.is_none() && bytes.len() <= crate::manifest::MAX_NZB_BYTES,
                    "Upload one NZB at a time"
                );
                upload = Some(String::from_utf8(bytes.to_vec())?);
            } else {
                ensure!(bytes.len() <= 8192, "API parameter too large");
                parameters.insert(name, String::from_utf8(bytes.to_vec())?);
            }
        }
    } else if form {
        let Form(fields): Form<HashMap<String, String>> = Form::from_request(request, &())
            .await
            .map_err(|_| anyhow::anyhow!("Invalid API form"))?;
        ensure!(
            fields.len() <= 64 && fields.values().all(|value| value.len() <= 8192),
            "API form exceeds size limit"
        );
        parameters.extend(fields);
    }
    let param = |key: &str| parameters.get(key).map(String::as_str).unwrap_or("");
    let mode = param("mode");
    ensure!(
        matches!(param("output"), "" | "json"),
        "Only JSON output is supported"
    );
    if mode == "version" {
        return Ok(json!({"version":env!("CARGO_PKG_VERSION"),"implementation":"foxytail"}));
    }
    if mode == "auth" {
        return Ok(json!({"auth":"apikey"}));
    }
    let full = same_key(param("apikey"), &store.config.api_key);
    ensure!(
        full || (matches!(mode, "addfile" | "addurl")
            && same_key(param("apikey"), &store.config.submission_key)),
        "API Key Incorrect"
    );
    match mode {
        "retry" | "queue" | "history" if mode == "retry" || param("name") == "retry" => {
            let id: Uuid = param("value").parse()?;
            let mut state = store.state.lock().await;
            let job = state
                .jobs
                .get_mut(&id)
                .ok_or_else(|| anyhow::anyhow!("Unknown download"))?;
            ensure!(
                job.status == "Failed",
                "Only failed downloads can be retried"
            );
            job.status = "Queued".into();
            job.error = None;
            store.save(&state).await?;
            store.changed.notify_one();
            Ok(json!({"status":true,"nzo_id":id,"nzo_ids":[id]}))
        }
        "foxytail_keys" => Ok(json!({"submission_key":store.config.submission_key})),
        "foxytail_settings" if param("name") == "save" => {
            crate::settings::update(store, serde_json::from_str(param("settings"))?).await?;
            Ok(json!({"status":true,"restarting":true}))
        }
        "foxytail_settings" => Ok(crate::settings::view(store).await),
        "addfile" | "addurl" => {
            ensure!(
                matches!(param("script"), "" | "Default" | "None"),
                "Post-processing scripts are not supported"
            );
            let nzb = if mode == "addfile" {
                upload.ok_or_else(|| anyhow::anyhow!("Missing NZB upload"))?
            } else {
                crate::fetch::nzb(param("name"), &store.config.indexer_hosts).await?
            };
            let title = (!param("nzbname").is_empty()).then(|| param("nzbname").to_owned());
            let id = store
                .submit(
                    &nzb,
                    title,
                    param("cat").into(),
                    param("priority") == "-2",
                    (!param("password").is_empty()).then(|| param("password").to_owned()),
                )
                .await?;
            Ok(json!({"status":true,"nzo_ids":[id]}))
        }
        "get_cats" => Ok(json!({"categories":["*"]})),
        "get_scripts" => Ok(json!({"scripts":["None"]})),
        "get_config" => Ok(
            json!({"config":{"misc":{"complete_dir":store.config.data_directory.join("complete")}}}),
        ),
        "queue" | "history" if param("name").is_empty() => {
            let state = store.state.lock().await;
            let mut jobs: Vec<_> = state
                .jobs
                .values()
                .filter(|job| {
                    let history = matches!(job.status.as_str(), "Completed" | "Failed");
                    history == (mode == "history")
                        && (param("nzo_ids").is_empty()
                            || param("nzo_ids")
                                .split(',')
                                .any(|id| id == job.id.to_string()))
                })
                .collect();
            jobs.sort_by_key(|job| (job.created_at, job.id));
            let start = param("start").parse::<usize>().unwrap_or(0);
            let limit = param("limit").parse::<usize>().unwrap_or(100).min(1000);
            let slots: Vec<_> = jobs.into_iter().skip(start).take(limit).map(|job| {
                let total=job.manifest.files.iter().flat_map(|file|&file.segments).map(|part|part.bytes).sum::<u64>();
                let percentage=if job.status == "Completed" {100.0} else {(job.downloaded_bytes as f64 / total.max(1) as f64 * 100.0).min(99.9)};
                json!({
                "nzo_id":job.id,"filename":job.title,"name":job.title,"cat":job.category,"status":job.status,
                "percentage":format!("{percentage:.1}"),"loaded":false,"downloaded_bytes":job.downloaded_bytes,"bytes_per_second":job.speed,
                "storage":if job.status == "Completed" {Some(job.folder(&store.config.data_directory))} else {None},
                "fail_message":job.error,"size":total
            })}).collect();
            Ok(json!({mode:{"slots":slots,"paused":state.paused}}))
        }
        "pause" | "resume" => {
            let mut state = store.state.lock().await;
            state.paused = mode == "pause";
            store.save(&state).await?;
            store.changed.notify_one();
            Ok(json!({"status":true}))
        }
        "queue" | "history" => {
            let id: Uuid = param("value").parse()?;
            let mut state = store.state.lock().await;
            let job = state
                .jobs
                .get_mut(&id)
                .ok_or_else(|| anyhow::anyhow!("Unknown download"))?;
            match param("name") {
                "pause"
                    if matches!(
                        job.status.as_str(),
                        "Queued" | "Downloading" | "Repairing" | "Extracting"
                    ) =>
                {
                    job.status = "Paused".into();
                    job.speed = 0.0;
                }
                "resume" if job.status == "Paused" => job.status = "Queued".into(),
                "delete" if param("del_files") != "1" => {
                    state.jobs.remove(&id);
                }
                _ => anyhow::bail!("Unsupported download action"),
            }
            store.save(&state).await?;
            store.changed.notify_one();
            Ok(json!({"status":true,"nzo_ids":[id]}))
        }
        _ => anyhow::bail!("Unsupported API mode"),
    }
}
