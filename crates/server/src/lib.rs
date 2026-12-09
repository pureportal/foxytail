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
pub mod franchises;
pub mod hardware;
pub mod imports;
pub mod integrations;
pub mod jobs;
pub(crate) mod languages;
pub mod logging;
mod media;
pub mod metadata;
pub mod mimorii;
pub mod movies;
pub mod music;
pub mod naming;
pub mod pairing;
pub mod playback;
pub mod provider_operations;
pub mod recommendations;
pub mod remote;
pub mod requests;
pub mod security;
pub mod speech;
pub mod television;
mod text;
pub mod uploads;
pub mod wanted;
pub mod youtube;

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderValue, StatusCode},
    middleware,
    routing::{any, delete, get, patch, post, put},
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
    pub(crate) app_updates: Arc<app_updates::ReleaseSource>,
    pub(crate) encoder_identity: Arc<tokio::sync::OnceCell<playback::cache::EncoderIdentity>>,
    pub(crate) downloader: Arc<downloader::Host>,
    pub(crate) speech: Arc<speech::Speech>,
    pub licence: Arc<pureportal_billing::LicenceClient>,
    pub auth: pureportal_auth::Auth,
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
    let auth = auth::identity_provider::build(&config, db.clone())?;
    Ok(AppState {
        app_updates: Arc::new(app_updates::ReleaseSource::new(
            config.app_updates_github_token.clone(),
        )?),
        config: Arc::new(config),
        db,
        redis,
        server_id,
        encoder_identity: Arc::new(tokio::sync::OnceCell::new()),
        downloader: Arc::new(downloader::Host::default()),
        speech: Arc::new(speech::Speech::default()),
        licence,
        auth,
    })
}
#[utoipa::path(get, path = "/.well-known/media-platform", operation_id = "discovery", responses((status = 200, body = api::models::Discovery), (status = "default", body = api::models::Error)), security(()))]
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
        pairing_supported: enabled,
    }))
}
#[utoipa::path(get, path = "/health/live", operation_id = "liveness", responses((status = 200)), security(()))]
async fn live() -> StatusCode {
    StatusCode::OK
}
#[utoipa::path(get, path = "/health/ready", operation_id = "readiness", responses((status = 200), (status = 503)), security(()))]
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
#[utoipa::path(get, path = "/api/v1/server/connection-options", operation_id = "connectionOptions", responses((status = 200, body = api::models::ConnectionOptions), (status = 401, body = api::models::Error), (status = 403, body = api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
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
#[utoipa::path(get, path = "/api/v1/server/capabilities", operation_id = "serverCapabilities", responses((status = 200, body = api::models::ServerCapabilities), (status = 401, body = api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
async fn capabilities(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> error::ApiResult<Json<api::models::ServerCapabilities>> {
    auth::authenticate(&state, &headers).await?;
    let assistant: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM ai_connections WHERE state='ready')")
            .fetch_one(&state.db)
            .await?;
    Ok(Json(api::models::ServerCapabilities {
        server_id: state.server_id,
        api_version: "1".into(),
        delivery: vec!["original".into(), "hls-fmp4".into()],
        video_transcoding: state.config.encoder.is_some() || state.config.cpu_transcode,
        assistant,
        speech: assistant && state.speech.available(&state),
    }))
}
pub fn router(state: AppState) -> Router {
    let assets = ServeDir::new(&state.config.web_root)
        .fallback(ServeFile::new(state.config.web_root.join("index.html")));
    let cors_config = state.config.clone();
    let origins = AllowOrigin::predicate(move |origin, _| {
        origin
            .to_str()
            .is_ok_and(|origin| cors_config.allows_client_origin(origin))
    });
    Router::new()
        .route("/api/v1/setup",get(auth::setup::status))
        .route("/health/live",get(live))
        .route("/api/v1/collections",get(collections::api::list).post(collections::api::create))
        .route("/api/v1/collections/choices",get(collections::api::choices))
        .route("/api/v1/collections/{id}",put(collections::api::rename).delete(collections::api::delete))
        .route("/api/v1/collections/{id}/entries",get(collections::entries::get).post(collections::entries::edit))
        .route("/api/v1/watchlist",get(collections::watchlist::list).put(collections::watchlist::save))
        .route("/health/ready",get(ready))
        .route("/api/v1/openapi.json",get(api::schema))
        .route("/.well-known/media-platform",get(discovery))
        .route("/api/v1/server/connection-options",get(connections))
        .route("/api/v1/server/capabilities",get(capabilities))
        .route("/api/v1/app-updates/android/{variant}",get(app_updates::latest))
        .route("/api/v1/app-updates/windows/{installer}",get(app_updates::windows::latest))
        .route("/api/v1/app-updates/windows/{installer}/{version}/installer",get(app_updates::windows::download))
        .route("/api/v1/app-updates/android/{variant}/{version}/apk",get(app_updates::download))
        .route("/api/v1/plan",get(billing::api::inspect))
        .route("/api/v1/plan/refresh",post(billing::api::refresh))
        .route("/api/v1/plan/checkouts",post(billing::api::checkout))
        .route("/api/v1/plan/checkouts/{id}",get(billing::api::checkout_progress))
        .route("/api/v1/plan/restore",post(billing::api::restore))
        .route("/api/v1/plan/play-purchase-ids",post(billing::api::play_purchase_ids))
        .route("/api/v1/plan/licence-file",put(billing::api::import_licence))
        .route("/api/v1/server/mimorii",get(mimorii::inspect).put(mimorii::enroll).patch(mimorii::preferences).delete(mimorii::disconnect))
        .route("/api/v1/ai",get(ai::api::overview))
        .route("/api/v1/ai/active",put(ai::api::activate))
        .route("/api/v1/ai/autopilot",put(ai::api::autopilot))
        .route("/api/v1/ai/connections",post(ai::api::connect))
        .route("/api/v1/ai/connections/{id}",delete(ai::api::disconnect))
        .route("/api/v1/ai/connections/{id}/code",post(ai::api::code))
        .route("/api/v1/ai/history",get(ai::api::history))
        .route("/api/v1/ai/callback",get(ai::api::callback))
        .route("/api/v1/auth/me",get(auth::me).patch(auth::access::update))
        .route("/api/v1/auth/api-tokens",post(auth::api_tokens::create))
        .route("/api/v1/auth/me/avatar",get(auth::avatar::inspect).put(auth::avatar::update).delete(auth::avatar::remove).layer(axum::extract::DefaultBodyLimit::max(auth::avatar::UPLOAD_LIMIT)))
        .route("/api/v1/auth/approve",post(auth::access::approve))
        .route("/api/v1/auth/session/lock",post(auth::access::lock))
        .route("/api/v1/auth/session/resume",post(auth::access::resume))
        .route("/api/v1/auth/session/viewers",get(auth::viewers::list).put(auth::viewers::choose))
        .route("/api/v1/profile/appearance",get(auth::appearance::inspect).put(auth::appearance::update))
        .route("/api/v1/accounts",get(auth::accounts).post(auth::create_account))
        .route("/api/v1/accounts/{id}",patch(auth::accounts::update_account).delete(auth::accounts::delete_account))
        .route("/api/v1/accounts/{id}/pin",delete(auth::accounts::clear_pin))
        .route("/api/v1/accounts/{id}/avatar",put(auth::avatar::update_account).delete(auth::avatar::remove_account).layer(axum::extract::DefaultBodyLimit::max(auth::avatar::UPLOAD_LIMIT)))
        .route("/api/v1/protected/pin",put(auth::set_pin))
        .route("/api/v1/protected/unlock",post(auth::unlock))
        .route("/api/v1/protected/lock",post(auth::lock))
        .route("/api/v1/auth/device/invitations",post(pairing::invitations::create))
        .route("/api/v1/auth/device/invitations/claim",post(pairing::invitations::claim))
        .route("/api/v1/auth/device/invitations/{id}",get(pairing::invitations::inspect).delete(pairing::invitations::cancel))
        .route("/oauth/device_authorization",post(pairing::grant::authorize))
        .route("/oauth/token",post(pairing::grant::token))
        .route("/oauth/revoke",post(pairing::grant::revoke))
        .route("/api/v1/server/sign-in-providers",get(auth::sign_in_providers::list).post(auth::sign_in_providers::save))
        .route("/api/v1/server/sign-in-providers/{id}",delete(auth::sign_in_providers::remove))
        .route("/api/v1/auth/device/cancel",post(pairing::cancel))
        .route("/api/v1/auth/authorization",get(pairing::authorization::review).post(pairing::authorization::decide))
        .route("/api/v1/auth/device/challenge",get(pairing::challenge))
        .route("/api/v1/auth/device/approve",post(pairing::approve))
        .route("/api/v1/server/pairing-policy",get(pairing::policy::inspect).put(pairing::policy::update))
        .route("/api/v1/server/pairing-history",get(pairing::history::list))
        .route("/api/v1/devices",get(pairing::devices))
        .route("/api/v1/devices/{id}",put(pairing::configuration::update).delete(pairing::revoke))
        .route("/api/v1/devices/{id}/settings",get(pairing::settings::inspect).put(pairing::settings::update))
        .route("/api/v1/device/settings",get(pairing::settings::current).put(pairing::settings::report))
        .route("/api/v1/libraries",get(catalog::libraries::list).post(catalog::layout::create))
        .route("/api/v1/libraries/{id}",patch(catalog::libraries::update).delete(catalog::deletion::delete))
        .route("/api/v1/storage/disks",get(catalog::disks::inspect))
        .route("/api/v1/storage/disks/folders",get(catalog::disks::folders))
        .route("/api/v1/removed-titles",get(catalog::removed_titles::count).delete(catalog::removed_titles::purge))
        .route("/api/v1/libraries/{id}/roots",post(catalog::layout::add_root))
        .route("/api/v1/libraries/{id}/folders/{folder_id}",delete(catalog::libraries::remove_folder))
        .route("/api/v1/discover",get(metadata::discover::browse))
        .route("/api/v1/discover/details",get(metadata::discover::details))
        .route("/api/v1/discover/genres",get(metadata::discover::genres))
        .route("/api/v1/discover/images/{size}/{file}",get(metadata::discover::images::image))
        .route("/api/v1/television/series",get(television::catalog::series))
        .route("/api/v1/television/series/facets",get(television::catalog::facets))
        .route("/api/v1/television/queue",get(television::queue::api::get).put(television::queue::api::set))
        .route("/api/v1/television/queue/claim",post(television::queue::api::claim))
        .route("/api/v1/television/queue/attach",post(television::queue::api::attach))
        .route("/api/v1/television/queue/navigate",post(television::queue::api::navigate))
        .route("/api/v1/television/series/{id}/expected",get(television::expected::inspect).put(television::expected::update))
        .route("/api/v1/television/orders/{id}/history",get(television::history::orders))
        .route("/api/v1/television/orders/{id}/history/{history_id}/restore",post(television::history::restore_order))
        .route("/api/v1/television/series/{id}/expected/history",get(television::history::expected))
        .route("/api/v1/television/series/{id}/expected/history/{history_id}/restore",post(television::history::restore_expected))
        .route("/api/v1/television/series/{id}/orders",get(television::orders::api::list).post(television::orders::api::create))
        .route("/api/v1/television/series/{id}/order",put(television::orders::api::select))
        .route("/api/v1/television/series/{id}/order-members",get(television::orders::api::members))
        .route("/api/v1/television/orders/{id}",get(television::orders::api::inspect).put(television::orders::api::update).delete(television::orders::api::delete))
        .route("/api/v1/television/reviews",get(television::matching::reviews))
        .route("/api/v1/television/items/{id}/match",put(television::matching::assign))
        .route("/api/v1/television/series/{id}",get(television::catalog::detail))
        .route("/api/v1/television/series/{id}/state",put(catalog::title_state::series))
        .route("/api/v1/television/series/{id}/episodes",get(television::catalog::episodes))
        .route("/api/v1/television/series/{id}/next",get(television::catalog::next))
        .route("/api/v1/television/episodes/{id}/watched",put(television::catalog::watched))
        .route("/api/v1/libraries/{id}/scan",post(catalog::scan))
        .route("/api/v1/storage-balance",get(balance::api::inspect).put(balance::api::update))
        .route("/api/v1/storage-balance/plan",get(balance::api::preview))
        .route("/api/v1/storage-balance/run",post(balance::api::start))
        .route("/api/v1/storage-balance/stop",post(balance::api::stop))
        .route("/api/v1/libraries/{id}/scan-schedule",get(catalog::schedule::inspect).put(catalog::schedule::update))
        .route("/api/v1/books",get(books::catalog::list))
        .route("/api/v1/books/series",get(books::catalog::series))
        .route("/api/v1/books/facets",get(books::catalog::facets))
        .route("/api/v1/books/{id}",get(books::catalog::detail))
        .route("/api/v1/books/{id}/progress",put(books::reading::save_progress).delete(books::reading::clear_progress))
        .route("/api/v1/books/{id}/files/{file}",get(books::reading::file))
        .route("/api/v1/books/{id}/files/{file}/pages/{page}",get(books::reading::page))
        .route("/api/v1/books/{id}/files/{file}/text",get(books::text::text))
        .route("/api/v1/books/{id}/assistant",post(books::assistant::ask))
        .route("/api/v1/books/{id}/assistant/{request}",get(books::assistant::answer))
        .route("/api/v1/franchises",get(franchises::api::list))
        .route("/api/v1/franchises/{id}",get(franchises::api::detail))
        .route("/api/v1/franchises/{id}/auto-request",put(auto_requests::franchises::update))
        .route("/api/v1/movies",get(movies::catalog::list))
        .route("/api/v1/movies/facets",get(movies::catalog::facets))
        .route("/api/v1/movies/reviews",get(movies::matching::reviews))
        .route("/api/v1/movies/items/{id}/match",put(movies::matching::assign))
        .route("/api/v1/movies/{id}",get(movies::catalog::detail))
        .route("/api/v1/movies/{id}/state",put(catalog::title_state::movie))
        .route("/api/v1/movies/{id}/metadata-links",get(metadata::ratings::links::inspect).put(metadata::ratings::links::update).delete(metadata::ratings::links::automatic))
        .route("/api/v1/movies/{id}/versions",get(movies::catalog::versions))
        .route("/api/v1/movies/{id}/edition",put(movies::catalog::select_edition))
        .route("/api/v1/movies/{id}/files",delete(movies::deletion::remove_all))
        .route("/api/v1/movies/{id}/files/{file_id}",delete(movies::deletion::remove_one))
        .route("/api/v1/movies/{id}/playback",post(movies::playback::resolve))
        .route("/api/v1/items",get(catalog::browse::items))
        .route("/api/v1/continue-watching",get(catalog::continue_watching::list))
        .route("/api/v1/continue-watching/{id}",delete(catalog::continue_watching::dismiss))
        .route("/api/v1/playback/sessions/{id}/lyrics",get(playback::lyrics::get))
        .route("/api/v1/items/{id}",get(catalog::item).patch(catalog::edit_item))
        .route("/api/v1/artwork/{kind}/{id}",get(artwork::get))
        .route("/api/v1/artwork/{kind}/{id}/selection",get(artwork::selection::inspect).put(artwork::selection::select))
        .route("/api/v1/artwork/{kind}/{id}/images",get(artwork::images::candidates))
        .route("/api/v1/artwork/{kind}/{id}/refresh",post(artwork::refresh::refresh_one))
        .route("/api/v1/server/artwork-refresh",get(artwork::refresh::inspect).put(artwork::refresh::update).post(artwork::refresh::refresh_all))
        .route("/api/v1/artwork/{kind}/{id}/images/{variant}",put(artwork::images::choose).delete(artwork::images::remove))
        .route("/api/v1/artwork/{kind}/{id}/images/{variant}/upload",put(artwork::images::upload).layer(axum::extract::DefaultBodyLimit::max(artwork::images::UPLOAD_LIMIT)))
        .route("/api/v1/items/{id}/tracks",get(playback::tracks::list))
        .route("/api/v1/items/{id}/languages",post(playback::languages::api::remember))
        .route("/api/v1/profile/playback-languages",get(playback::languages::api::inspect).put(playback::languages::api::update))
        .route("/api/v1/movies/{id}/languages",get(playback::languages::api::movie).delete(playback::languages::api::forget_movie))
        .route("/api/v1/television/series/{id}/languages",get(playback::languages::api::series).delete(playback::languages::api::forget_series))
        .route("/api/v1/items/{id}/metadata",get(metadata::inspect))
        .route("/api/v1/libraries/{id}/catalog",post(catalog::import::import))
        .route("/api/v1/items/{id}/metadata/history",get(metadata::history))
        .route("/api/v1/items/{id}/metadata/history/{history_id}/restore",post(metadata::restore))
        .route("/api/v1/items/{id}/favorite",put(catalog::favorite).delete(catalog::unfavorite))
        .route("/api/v1/items/{id}/watched",put(catalog::watched))
        .route("/api/v1/recommendations",post(recommendations::api::ask))
        .route("/api/v1/recommendations/{id}",get(recommendations::api::answer))
        .route("/api/v1/speech",put(speech::api::update))
        .route("/api/v1/speech/warmup",post(speech::api::warmup))
        .route("/api/v1/speech/transcriptions",post(speech::api::transcribe))
        .route("/api/v1/requests",get(requests::list).post(requests::create))
        .route("/api/v1/requests/summary",get(requests::summary))
        .route("/api/v1/requests/quota",get(requests::policy::api::inspect_usage))
        .route("/api/v1/request-policy-profiles",get(requests::policy::profiles::list))
        .route("/api/v1/profiles/{id}/request-policy",get(requests::policy::api::inspect_policy).put(requests::policy::api::update_policy))
        .route("/api/v1/requests/{id}",get(requests::detail).patch(requests::transition))
        .route("/api/v1/integrations",get(integrations::configuration::list).post(integrations::configuration::create))
        .route("/api/v1/integrations/{id}",patch(integrations::configuration::set_enabled).put(integrations::configuration::update).delete(integrations::configuration::delete))
        .route("/api/v1/integrations/{id}/test",post(integrations::diagnostics::start))
        .route("/api/v1/indexer-priority",put(integrations::indexer::priority::update))
        .route("/api/v1/downloader",get(downloader::settings::view).put(downloader::settings::update))
        .route("/api/v1/downloader/space",put(downloader::settings::update_space))
        .route("/api/v1/downloader/reconnect",post(downloader::settings::reconnect))
        .route("/api/v1/downloads",get(integrations::downloads::queue))
        .route("/api/v1/downloads/{download_id}/import-review",get(acquisition_import::review::inspect))
        .route("/api/v1/downloads/action",post(integrations::downloads::action))
        .route("/api/v1/acquisitions/{id}/submission",get(integrations::submissions::review::inspect).delete(integrations::submissions::review::cancel))
        .route("/api/v1/integrations/{id}/capabilities",post(integrations::indexer::capabilities))
        .route("/api/v1/wanted",get(wanted::inspect).put(wanted::update))
        .route("/api/v1/naming",get(naming::inspect))
        .route("/api/v1/naming/{kind}",put(naming::update))
        .route("/api/v1/naming/{kind}/preview",post(naming::preview))
        .route("/api/v1/requests/{id}/search-monitor",get(integrations::indexer::monitor::inspect).put(integrations::indexer::monitor::update))
        .route("/api/v1/requests/{id}/searches",get(integrations::indexer::searches::list))
        .route("/api/v1/requests/{id}/release-search",post(integrations::indexer::search))
        .route("/api/v1/requests/{id}/release-search/{search_id}/next",post(integrations::indexer::search::pages::next))
        .route("/api/v1/requests/{id}/releases",get(integrations::indexer::browse::list))
        .route("/api/v1/requests/{id}/releases/{release_id}/submit",post(integrations::indexer::submit))
         .route("/api/v1/metadata/search",post(metadata::search::start))
        .route("/api/v1/metadata/search/providers",get(metadata::search::providers))
        .route("/api/v1/provider-operations/{id}",get(provider_operations::inspect).delete(provider_operations::cancel))
        .route("/api/v1/requests/from-provider",post(metadata::search::request))
        .route("/api/v1/auto-requests",get(auto_requests::inspect))
        .route("/api/v1/auto-requests/{kind}/{list}",put(auto_requests::update))
        .route("/api/v1/metadata/providers",get(metadata::provider::manifests))
        .route("/api/v1/metadata/credits",get(metadata::provider::credits))
        .route("/api/v1/libraries/{id}/metadata-policy",get(metadata::policy::inspect).put(metadata::policy::update))
        .route("/api/v1/integrations/{id}/metadata",post(metadata::provider::fetch))
        .route("/api/v1/items/{id}/metadata/refresh",post(metadata::provider::refresh))
        .route("/api/v1/items/{id}/metadata/fields/{field}/override",delete(metadata::reset_override))
        .route("/api/v1/server/playback-cache",get(playback::cache::settings::inspect).put(playback::cache::settings::update))
        .route("/api/v1/playback/plans",post(playback::plan))
        .route("/api/v1/offline/downloads",post(playback::offline::prepare))
        .route("/api/v1/offline/downloads/{id}",delete(playback::offline::remove))
        .route("/api/v1/offline/downloads/{id}/complete",post(playback::offline::complete))
        .route("/api/v1/offline/downloads/{id}/media",get(playback::offline::delivery::media).head(playback::offline::delivery::media))
        .route("/api/v1/offline/downloads/{id}/hls/{asset}",get(playback::offline::delivery::hls).head(playback::offline::delivery::hls))
        .route("/api/v1/offline/downloads/{id}/subtitles/{subtitle}",get(playback::offline::delivery::subtitle))
        .route("/api/v1/offline/downloads/{id}/artwork",get(playback::offline::delivery::artwork))
        .route("/api/v1/offline/sync",post(playback::offline::sync::sync))
        .route("/api/v1/activity/streams",get(playback::activity::api::streams))
        .route("/api/v1/activity/history",get(playback::activity::api::history))
        .route("/api/v1/playback/sessions",post(playback::create))
        .route("/api/v1/playback/sessions/{id}",delete(playback::cancel))
        .route("/api/v1/playback/sessions/{id}/progress",post(playback::progress))
        .route("/api/v1/playback/sessions/{id}/renew",post(playback::renew))
        .route("/api/v1/playback/sessions/{id}/original",get(playback::original).head(playback::original))
        .route("/api/v1/playback/sessions/{id}/subtitles.vtt",get(playback::subtitles::serve).head(playback::subtitles::serve))
        .route("/api/v1/playback/sessions/{id}/preview.jpg",get(playback::preview::serve))
        .route("/api/v1/playback/sessions/{id}/hls/{asset}",get(playback::hls).head(playback::hls))
        .route("/api/v1/remote/receivers",get(remote::receivers))
        .route("/api/v1/remote/receivers/{id}/commands",post(remote::send))
        .route("/api/v1/remote/receiver",post(remote::receive))
        .route("/api/v1/music/playlists",get(music::playlists::list).post(music::playlists::create))
        .route("/api/v1/music/artists",get(music::catalog::artists))
        .route("/api/v1/music/metadata/{kind}/{id}",get(music::entities::inspect).put(music::entities::edit))
        .route("/api/v1/music/metadata/{kind}/{id}/history",get(music::entities::history::list))
        .route("/api/v1/music/metadata/{kind}/{id}/history/{history_id}/restore",post(music::entities::history::restore))
        .route("/api/v1/music/artists/{id}",get(music::catalog::artist))
        .route("/api/v1/music/releases",get(music::catalog::releases))
        .route("/api/v1/music/facets",get(music::catalog::facets))
        .route("/api/v1/music/releases/{id}",get(music::catalog::release))
        .route("/api/v1/music/releases/{id}/tracks",get(music::catalog::tracks))
        .route("/api/v1/music/playlists/{id}",get(music::playlists::get).put(music::playlists::update).delete(music::playlists::delete))
        .route("/api/v1/music/queue",get(music::queue::get).put(music::queue::set))
        .route("/api/v1/music/queue/navigate",post(music::queue::navigate))
        .route("/api/v1/events",get(requests::events))
        .route("/api/v1/jobs",get(jobs::list))
        .route("/api/v1/uploads",get(uploads::list).post(uploads::create))
        .route("/api/v1/uploads/{id}",get(uploads::inspect).delete(uploads::cancel))
        .route("/api/v1/uploads/{id}/content",put(uploads::append).layer(axum::extract::DefaultBodyLimit::max(uploads::CHUNK_BODY_LIMIT)))
        .route("/api/v1/uploads/{id}/episode",put(uploads::episode))
        .route("/api/v1/imports",get(imports::list).post(imports::create))
        .route("/api/v1/imports/{id}/retry",post(imports::retry))
        .route("/api/v1/youtube/setup",get(youtube::setup::inspect).put(youtube::setup::update).delete(youtube::setup::remove))
        .route("/api/v1/youtube/account",get(youtube::account::inspect).delete(youtube::account::sign_out))
        .route("/api/v1/youtube/sign-in",post(youtube::account::start).delete(youtube::account::cancel))
        .route("/api/v1/youtube/sign-in/poll",post(youtube::account::poll))
        .route("/api/v1/youtube/home",get(youtube::browse::home))
        .route("/api/v1/youtube/feed",get(youtube::browse::feed))
        .route("/api/v1/youtube/subscriptions",get(youtube::browse::subscriptions))
        .route("/api/v1/youtube/library",get(youtube::browse::library))
        .route("/api/v1/youtube/history",get(youtube::browse::history))
        .route("/api/v1/youtube/search",get(youtube::browse::search))
        .route("/api/v1/youtube/playlists/{id}",get(youtube::browse::playlist))
        .route("/api/v1/youtube/channels/{id}",get(youtube::channels::detail))
        .route("/api/v1/youtube/channels/{id}/videos",get(youtube::channels::videos))
        .route("/api/v1/youtube/channels/{id}/playlists",get(youtube::channels::playlists))
        .route("/api/v1/youtube/channels/{id}/subscription",put(youtube::channels::subscribe))
        .route("/api/v1/youtube/videos/{id}",get(youtube::watch::detail))
        .route("/api/v1/youtube/videos/{id}/rating",put(youtube::watch::rate))
        .route("/api/v1/youtube/videos/{id}/progress",put(youtube::watch::save_progress).delete(youtube::watch::dismiss_progress))
        .route("/api/{*path}",any(|| async { error::ApiError(StatusCode::NOT_FOUND,"not_found") }))
        .merge(state.auth.router().with_state(()))
        .fallback_service(assets)
        .layer(axum::extract::DefaultBodyLimit::max(1024*1024))
        .layer(middleware::from_fn(error::normalize))
        .layer(middleware::from_fn_with_state(state.clone(),auth::csrf))
        .layer(CorsLayer::new().allow_origin(origins).allow_credentials(true).allow_methods([axum::http::Method::GET,axum::http::Method::HEAD,axum::http::Method::POST,axum::http::Method::PUT,axum::http::Method::PATCH,axum::http::Method::DELETE]).allow_headers([axum::http::header::CONTENT_TYPE,axum::http::header::AUTHORIZATION,axum::http::header::RANGE,axum::http::HeaderName::from_static("x-csrf-token"),axum::http::HeaderName::from_static("x-foxytail-profile"),axum::http::HeaderName::from_static("x-foxytail-permissions")]))
        .layer(middleware::from_fn(delivery::compression_scope))
        .layer(delivery::compression())
        .layer(middleware::from_fn(delivery::cache_policy))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::REFERRER_POLICY,HeaderValue::from_static("no-referrer")))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::X_CONTENT_TYPE_OPTIONS,HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(axum::http::header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; font-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:*; worker-src 'self' blob:; frame-src 'self' blob: https://www.youtube.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'")))
        .with_state(state)
}
