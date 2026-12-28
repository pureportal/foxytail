pub mod acquisition_import;
pub mod ai;
pub mod api;
pub mod app_updates;
pub mod artwork;
pub mod auth;
pub mod auto_requests;
pub mod balance;
pub mod billing;
pub mod books;
pub mod catalog;
pub mod collections;
pub mod config;
mod database;
mod delivery;
pub mod discovery;
pub mod downloader;
pub mod error;
pub mod following;
pub mod franchises;
pub mod hardware;
pub mod home;
pub mod imports;
pub mod integrations;
pub mod jobs;
pub(crate) mod languages;
pub mod logging;
mod mcp;
mod media;
pub mod metadata;
pub mod mimorii;
pub mod movies;
pub mod music;
pub mod naming;
pub mod notifications;
mod oauth;
mod open;
pub mod pairing;
pub mod people;
pub mod playback;
pub mod provider_operations;
pub mod recommendations;
pub mod remote;
pub mod requests;
pub mod security;
pub(crate) mod segments;
pub mod speech;
pub mod television;
mod text;
pub mod uploads;
pub mod wanted;
pub mod webhooks;
pub mod youtube;

use app_updates::android::AndroidPackages;
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderValue, StatusCode},
    middleware,
    routing::{any, get, post, put},
};
use config::Config;
use redis::aio::ConnectionManager;
use sqlx::{PgPool, postgres::PgPoolOptions};
use std::sync::Arc;
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub server_id: Uuid,
    pub(crate) android_packages: Arc<AndroidPackages>,
    pub(crate) encoder_identity: Arc<tokio::sync::OnceCell<playback::cache::EncoderIdentity>>,
    pub(crate) downloader: Arc<downloader::Host>,
    pub(crate) speech: Arc<speech::Speech>,
    pub(crate) ai: pureportal_ai::Service,
    pub licence: Arc<pureportal_billing::LicenceClient>,
    pub auth: pureportal_auth::Auth,
    pub(crate) oauth: Arc<oauth::Authorization>,
}

impl AppState {
    pub fn with_config(mut self, config: Config) -> anyhow::Result<Self> {
        self.oauth = oauth::server(&config, self.db.clone(), None)?;
        self.auth = auth::identity_provider::build(&config, self.db.clone(), self.oauth.clone())?;
        self.android_packages = Arc::new(AndroidPackages::new(config.apps_root.clone()));
        self.config = Arc::new(config);
        Ok(self)
    }
}

pub async fn connect(config: Config, migrate: bool) -> anyhow::Result<AppState> {
    let schema = config.schema.clone();
    let db = PgPoolOptions::new()
        .max_connections(16)
        .after_connect(move |connection, _| {
            let search_path = format!("{schema}, public");
            Box::pin(async move {
                sqlx::query("SELECT set_config('search_path',$1,false)")
                    .bind(search_path)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect_with(config.database.clone())
        .await?;
    if migrate {
        database::migrate(&db, &config.schema).await?;
    }
    integrations::bundled::register(&db, &config.master_key).await?;
    let server_id = sqlx::query_scalar("SELECT server_id FROM installation WHERE id")
        .fetch_one(&db)
        .await?;
    let redis = ConnectionManager::new(redis::Client::open(config.redis_url.clone())?).await?;
    let licence = Arc::new(billing::client(&config)?);
    let oauth = oauth::server(&config, db.clone(), None)?;
    let auth = auth::identity_provider::build(&config, db.clone(), oauth.clone())?;
    let ai = ai::service(&config, db.clone())?;
    Ok(AppState {
        android_packages: Arc::new(AndroidPackages::new(config.apps_root.clone())),
        config: Arc::new(config),
        db,
        redis,
        server_id,
        encoder_identity: Arc::new(tokio::sync::OnceCell::new()),
        downloader: Arc::new(downloader::Host::default()),
        speech: Arc::new(speech::Speech::default()),
        ai,
        licence,
        auth,
        oauth,
    })
}
async fn discovery(
    State(state): State<AppState>,
) -> error::ApiResult<Json<api::models::Discovery>> {
    let enabled = sqlx::query_scalar("SELECT enabled FROM pairing_policy WHERE id")
        .fetch_one(&state.db)
        .await?;
    Ok(Json(api::models::Discovery {
        server_id: state.server_id,
        display_name: "Foxytail".into(),
        api_version: "1".into(),
        version: app_updates::VERSION.into(),
        pairing_supported: enabled,
    }))
}
async fn live() -> StatusCode {
    StatusCode::OK
}
async fn ready(State(state): State<AppState>) -> StatusCode {
    let available = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        let mut redis = state.redis.clone();
        sqlx::query("SELECT 1").execute(&state.db).await.is_ok()
            && redis::cmd("PING")
                .query_async::<String>(&mut redis)
                .await
                .is_ok()
    })
    .await;
    if matches!(available, Ok(true)) {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}
async fn connections(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> error::ApiResult<Json<api::models::ConnectionOptions>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    Ok(Json(api::models::ConnectionOptions {
        server_id: state.server_id,
        public_url: state
            .config
            .public_origin(&headers)
            .ok_or(error::ApiError(StatusCode::BAD_REQUEST, "invalid_host"))?
            .to_string(),
        local_http: state.config.local_http,
    }))
}
async fn capabilities(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> error::ApiResult<Json<api::models::ServerCapabilities>> {
    auth::authenticate(&state, &headers).await?;
    let assistant = ai::ready(&state).await?;
    Ok(Json(api::models::ServerCapabilities {
        server_id: state.server_id,
        api_version: "1".into(),
        delivery: vec!["original".into(), "hls-fmp4".into()],
        video_transcoding: state.config.encoder.is_some() || state.config.cpu_transcode,
        assistant,
        speech: assistant && state.speech.available(&state),
    }))
}
pub fn router(state: AppState) -> anyhow::Result<Router> {
    let assets = ServeDir::new(&state.config.web_root)
        .fallback(ServeFile::new(state.config.web_root.join("index.html")));
    let (api, operations) = api::build(&state).map_err(anyhow::Error::msg)?;
    let mcp = mcp::endpoint(&state, api, state.oauth.clone()).map_err(anyhow::Error::msg)?;
    let endpoints = oauth::server(
        &state.config,
        state.db.clone(),
        Some(Arc::new(oauth::NativeClients(state.clone()))),
    )?;
    let cors_config = state.config.clone();
    let origins = AllowOrigin::predicate(move |origin, _| {
        origin
            .to_str()
            .is_ok_and(|origin| cors_config.allows_client_origin(origin))
    });
    Ok(Router::new()
        .route("/health/live",get(live))
        .route("/health/ready",get(ready))
        .route("/.well-known/media-platform",get(discovery))
        .route("/api/v1/server/connection-options",get(connections))
        .route("/api/v1/server/capabilities",get(capabilities))
        .route("/api/v1/app-updates/android/{variant}",get(app_updates::android::latest))
        .route("/api/v1/app-updates/windows/{installer}",get(app_updates::windows::latest))
        .route("/api/v1/app-updates/windows/{installer}/{version}/installer",get(app_updates::windows::download))
        .route("/api/v1/app-updates/android/{variant}/{version}/apk",get(app_updates::android::download))
        .route("/api/v1/ai",get(ai::api::overview))
        .route("/api/v1/ai/autopilot",put(ai::api::autopilot))
        .route("/api/v1/ai/history",get(ai::api::history))
        .route_service("/api/v1/ai/settings",ai::api::settings(&state))
        .route_service("/api/v1/ai/settings/{*path}",ai::api::settings(&state))
        .route("/oauth/device_authorization",post(pairing::grant::authorize))
        .route("/api/v1/discover/images/{size}/{file}",get(metadata::discover::images::image))
        .route("/api/v1/books/{id}/files/{file}",get(books::reading::file))
        .route("/api/v1/books/{id}/files/{file}/pages/{page}",get(books::reading::page))
        .route("/api/v1/playback/sessions/{id}/lyrics",get(playback::lyrics::get))
        .route("/api/v1/artwork/{kind}/{id}",get(artwork::get))
        .route("/api/v1/speech/transcriptions",post(speech::api::transcribe))
        .route("/api/v1/offline/downloads/{id}/media",get(playback::offline::delivery::media).head(playback::offline::delivery::media))
        .route("/api/v1/offline/downloads/{id}/hls/{asset}",get(playback::offline::delivery::hls).head(playback::offline::delivery::hls))
        .route("/api/v1/offline/downloads/{id}/subtitles/{subtitle}",get(playback::offline::delivery::subtitle))
        .route("/api/v1/offline/downloads/{id}/artwork",get(playback::offline::delivery::artwork))
        .route("/api/v1/playback/sessions/{id}/original",get(playback::original).head(playback::original))
        .route("/api/v1/playback/sessions/{id}/subtitles.vtt",get(playback::subtitles::serve).head(playback::subtitles::serve))
        .route("/api/v1/playback/sessions/{id}/preview.jpg",get(playback::preview::serve))
        .route("/api/v1/playback/sessions/{id}/hls/{asset}",get(playback::hls).head(playback::hls))
        .route("/api/v1/events",get(requests::events))
        .route("/api/v1/uploads/{id}/content",put(uploads::append).layer(axum::extract::DefaultBodyLimit::max(uploads::CHUNK_BODY_LIMIT)))
        .route("/api/{*path}",any(|| async { error::ApiError(StatusCode::NOT_FOUND,"not_found") }))
        .route("/open/{entity_type}/{id}",get(open::open))
        .route_service("/icon.svg",ServeFile::new(state.config.web_root.join("brand/foxytail.svg")))
        .route_service("/icon-512.png",ServeFile::new(state.config.web_root.join("brand/icon-512.png")))
        .merge(operations.with_state(()))
        .merge(mcp.router().with_state(()))
        .merge(pureportal_api::oauth::oauth_router(endpoints).with_state(()))
        .merge(oauth::routes(state.config.web_root.join("index.html")))
        .merge(state.auth.router().with_state(()))
        .fallback_service(assets)
        .layer(axum::extract::DefaultBodyLimit::max(1024*1024))
        .layer(middleware::from_fn_with_state(state.clone(),auth::csrf))
        .layer(middleware::from_fn(error::normalize))
        .layer(middleware::from_fn(oauth::client_address))
        .layer(CorsLayer::new().allow_origin(origins).allow_credentials(true).allow_methods([axum::http::Method::GET,axum::http::Method::HEAD,axum::http::Method::POST,axum::http::Method::PUT,axum::http::Method::PATCH,axum::http::Method::DELETE]).allow_headers([axum::http::header::CONTENT_TYPE,axum::http::header::AUTHORIZATION,axum::http::header::RANGE,axum::http::HeaderName::from_static("x-csrf-token"),axum::http::HeaderName::from_static("x-foxytail-profile"),axum::http::HeaderName::from_static("x-foxytail-permissions")]))
        .layer(middleware::from_fn(delivery::compression_scope))
        .layer(delivery::compression())
        .layer(middleware::from_fn(delivery::cache_policy))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::REFERRER_POLICY,HeaderValue::from_static("same-origin")))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::X_CONTENT_TYPE_OPTIONS,HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; font-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:*; worker-src 'self' blob:; frame-src 'self' blob: https://www.youtube.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'")))
        .with_state(state))
}
