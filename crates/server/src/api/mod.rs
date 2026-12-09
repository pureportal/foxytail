pub mod models;

use crate::error::{ApiError, ApiResult};
use axum::{Json, http::StatusCode};
use serde::de::DeserializeOwned;
use serde_json::Value;
use utoipa::{Modify, OpenApi};

pub fn response<T: DeserializeOwned>(value: Value) -> ApiResult<Json<T>> {
    serde_json::from_value(value).map(Json).map_err(|_| {
        tracing::error!(
            error_code = "response_contract_failure",
            "Response contract failed"
        );
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    })
}

struct Security;
impl Modify for Security {
    fn modify(&self, api: &mut utoipa::openapi::OpenApi) {
        use utoipa::openapi::security::{
            ApiKey, ApiKeyValue, Http, HttpAuthScheme, SecurityScheme,
        };
        let components = api.components.as_mut().unwrap();
        components.add_security_scheme(
            "bearer",
            SecurityScheme::Http(Http::new(HttpAuthScheme::Bearer)),
        );
        components.add_security_scheme(
            "cookie",
            SecurityScheme::ApiKey(ApiKey::Cookie(ApiKeyValue::new("media_session"))),
        );
        components.add_security_scheme(
            "csrf",
            SecurityScheme::ApiKey(ApiKey::Header(ApiKeyValue::new("X-CSRF-Token"))),
        );
        components.add_security_scheme(
            "ticket",
            SecurityScheme::ApiKey(ApiKey::Query(ApiKeyValue::new("ticket"))),
        );
        api.openapi = utoipa::openapi::OpenApiVersion::Version31;
        for path in api.paths.paths.values_mut() {
            if let Some(head) = path.head.as_mut() {
                head.operation_id = head.operation_id.as_ref().map(|id| format!("{id}_head"));
            }
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    info(title = "Foxytail API", version = "1.0.0", license(name = "FCL-1.0-ALv2", url = "https://fcl.dev/")),
    modifiers(&Security),
    components(schemas(crate::artwork::models::ArtworkVariant, crate::television::catalog::EpisodeOrder, crate::television::catalog::SeriesSort, crate::movies::catalog::MovieSort, crate::catalog::ordering::SortOrder, crate::catalog::browse::CatalogSection, crate::catalog::browse::CatalogSort, crate::catalog::filters::WatchStatus, crate::books::models::BookSort, crate::books::models::BookCategory, crate::youtube::models::YoutubeUploadKind, crate::auto_requests::AutoRequestKind, crate::auto_requests::AutoRequestList, crate::collections::models::ChoiceKind, crate::collections::models::WatchlistKind, crate::collections::models::WatchlistSort, crate::billing::api::OfferChannel)),
    paths(
        crate::app_updates::latest, crate::app_updates::download,
        crate::youtube::setup::inspect, crate::youtube::setup::update, crate::youtube::setup::remove,
        crate::youtube::account::inspect, crate::youtube::account::start, crate::youtube::account::poll,
        crate::youtube::account::cancel, crate::youtube::account::sign_out,
        crate::youtube::browse::home, crate::youtube::browse::feed, crate::youtube::browse::subscriptions,
        crate::youtube::browse::library, crate::youtube::browse::history, crate::youtube::browse::search, crate::youtube::browse::playlist,
        crate::youtube::channels::detail, crate::youtube::channels::videos, crate::youtube::channels::playlists, crate::youtube::channels::subscribe,
        crate::youtube::watch::detail, crate::youtube::watch::rate, crate::youtube::watch::save_progress, crate::youtube::watch::dismiss_progress,
        crate::app_updates::windows::latest, crate::app_updates::windows::download,
        crate::billing::api::inspect, crate::billing::api::refresh, crate::billing::api::checkout, crate::billing::api::checkout_progress, crate::billing::api::restore, crate::billing::api::play_purchase_ids, crate::billing::api::import_licence,
        crate::mimorii::inspect, crate::mimorii::enroll, crate::mimorii::disconnect, crate::mimorii::preferences,
        crate::books::assistant::ask, crate::books::assistant::answer,
        crate::ai::api::overview, crate::ai::api::connect, crate::ai::api::code, crate::ai::api::disconnect, crate::ai::api::activate, crate::ai::api::autopilot, crate::ai::api::history, crate::integrations::indexer::searches::list,
        crate::speech::api::update, crate::speech::api::warmup, crate::speech::api::transcribe,
        crate::live, crate::ready, crate::discovery, crate::connections, crate::capabilities, schema,
        crate::metadata::ratings::links::inspect, crate::metadata::ratings::links::update, crate::metadata::ratings::links::automatic,
        crate::playback::cache::settings::inspect, crate::playback::cache::settings::update,
        crate::collections::api::list,crate::collections::api::create,crate::collections::api::rename,crate::collections::api::delete,crate::collections::api::choices,
        crate::collections::entries::get,crate::collections::entries::edit,crate::collections::watchlist::list,crate::collections::watchlist::save,
        crate::auth::me, crate::auth::api_tokens::create,
        crate::auth::setup::status,
        crate::auth::accounts, crate::auth::create_account,
        crate::auth::accounts::update_account, crate::auth::accounts::delete_account, crate::auth::accounts::clear_pin,
        crate::auth::set_pin, crate::auth::unlock, crate::auth::lock,
        crate::auth::access::approve, crate::auth::access::lock, crate::auth::access::resume, crate::auth::viewers::list, crate::auth::viewers::choose, crate::auth::avatar::inspect, crate::auth::avatar::update, crate::auth::avatar::remove, crate::auth::avatar::update_account, crate::auth::avatar::remove_account, crate::auth::appearance::inspect, crate::auth::appearance::update, crate::auto_requests::inspect, crate::auto_requests::update, crate::auto_requests::franchises::update, crate::auth::access::update,
        crate::pairing::grant::authorize, crate::pairing::grant::token, crate::pairing::grant::revoke, crate::auth::sign_in_providers::list, crate::auth::sign_in_providers::save, crate::auth::sign_in_providers::remove, crate::pairing::authorization::review, crate::pairing::authorization::decide, crate::pairing::challenge, crate::pairing::cancel,
        crate::playback::activity::api::streams, crate::playback::activity::api::history, crate::pairing::approve, crate::pairing::devices, crate::pairing::revoke, crate::pairing::configuration::update, crate::pairing::settings::current, crate::pairing::settings::report, crate::pairing::settings::inspect, crate::pairing::settings::update,
        crate::pairing::invitations::create, crate::pairing::invitations::inspect,
        crate::pairing::invitations::cancel, crate::pairing::invitations::claim,
        crate::pairing::policy::inspect, crate::pairing::policy::update, crate::pairing::history::list,
        crate::catalog::libraries::list, crate::catalog::layout::create, crate::catalog::libraries::update, crate::catalog::deletion::delete, crate::catalog::removed_titles::count, crate::catalog::removed_titles::purge, crate::catalog::libraries::remove_folder, crate::catalog::layout::add_root, crate::catalog::disks::inspect, crate::catalog::disks::folders, crate::catalog::scan,
        crate::metadata::discover::browse, crate::metadata::discover::details, crate::metadata::discover::genres, crate::metadata::discover::images::image,
        crate::catalog::schedule::inspect, crate::catalog::schedule::update,
        crate::balance::api::inspect, crate::balance::api::update, crate::balance::api::preview, crate::balance::api::start, crate::balance::api::stop,
        crate::books::catalog::list, crate::books::catalog::series, crate::books::catalog::facets, crate::books::catalog::detail,
        crate::books::reading::file, crate::books::reading::page, crate::books::text::text, crate::books::reading::save_progress, crate::books::reading::clear_progress,
        crate::movies::catalog::list, crate::movies::catalog::facets, crate::movies::catalog::detail,
        crate::catalog::title_state::movie, crate::catalog::title_state::series,
        crate::franchises::api::list, crate::franchises::api::detail,
        crate::recommendations::api::ask, crate::recommendations::api::answer,
        crate::artwork::refresh::inspect, crate::artwork::refresh::update, crate::artwork::refresh::refresh_all, crate::artwork::refresh::refresh_one,
        crate::artwork::images::candidates, crate::artwork::images::choose, crate::artwork::images::upload, crate::artwork::images::remove,
        crate::movies::catalog::versions, crate::movies::catalog::select_edition,
        crate::movies::deletion::remove_all, crate::movies::deletion::remove_one,
        crate::movies::matching::reviews, crate::movies::matching::assign,
        crate::movies::playback::resolve,
        crate::catalog::browse::items, crate::catalog::continue_watching::list, crate::catalog::continue_watching::dismiss, crate::catalog::item, crate::catalog::import::import, crate::artwork::get, crate::artwork::selection::inspect,crate::artwork::selection::select,
        crate::catalog::edit_item, crate::catalog::favorite, crate::catalog::unfavorite,
        crate::metadata::inspect, crate::metadata::history, crate::metadata::restore,
        crate::metadata::reset_override,
        crate::metadata::provider::manifests, crate::metadata::provider::fetch, crate::metadata::provider::refresh,
        crate::metadata::provider::credits,
        crate::metadata::policy::inspect, crate::metadata::policy::update,
        crate::catalog::watched, crate::requests::list, crate::requests::create,
        crate::requests::detail, crate::requests::summary, crate::requests::transition, crate::requests::events,
        crate::requests::policy::api::inspect_usage, crate::requests::policy::api::inspect_policy, crate::requests::policy::api::update_policy,
        crate::requests::policy::profiles::list,
        crate::integrations::configuration::list, crate::integrations::configuration::create, crate::integrations::diagnostics::start,
        crate::integrations::configuration::set_enabled, crate::integrations::configuration::update, crate::integrations::configuration::delete,
        crate::integrations::indexer::priority::update,
        crate::integrations::indexer::capabilities, crate::integrations::indexer::search,
        crate::integrations::indexer::search::pages::next,
        crate::integrations::indexer::browse::list, crate::integrations::indexer::submit,
        crate::integrations::indexer::monitor::inspect, crate::integrations::indexer::monitor::update,
        crate::wanted::inspect, crate::wanted::update,
        crate::naming::inspect, crate::naming::update, crate::naming::preview,
        crate::acquisition_import::review::inspect,
        crate::integrations::downloads::queue, crate::integrations::downloads::action,
        crate::downloader::settings::view, crate::downloader::settings::update, crate::downloader::settings::update_space, crate::downloader::settings::reconnect,
        crate::integrations::submissions::review::inspect, crate::integrations::submissions::review::cancel,
        crate::metadata::search::start, crate::metadata::search::providers, crate::metadata::search::request,
        crate::provider_operations::inspect, crate::provider_operations::cancel,
        crate::playback::plan, crate::playback::create, crate::playback::cancel,
        crate::playback::progress, crate::playback::renew, crate::playback::original,
        crate::playback::hls, crate::music::playlists::browse::list, crate::music::playlists::create,
        crate::remote::receivers, crate::remote::send, crate::remote::receive,
        crate::playback::offline::prepare, crate::playback::offline::remove, crate::playback::offline::complete,
        crate::playback::offline::delivery::media, crate::playback::offline::delivery::hls, crate::playback::offline::delivery::subtitle,
        crate::playback::offline::delivery::artwork, crate::playback::offline::sync::sync,
        crate::playback::tracks::list, crate::playback::languages::api::remember,
        crate::playback::languages::api::inspect, crate::playback::languages::api::update,
        crate::playback::languages::api::movie, crate::playback::languages::api::forget_movie,
        crate::playback::languages::api::series, crate::playback::languages::api::forget_series,
        crate::playback::subtitles::serve, crate::playback::preview::serve, crate::playback::lyrics::get,
        crate::music::catalog::artists, crate::music::catalog::artist,
        crate::music::entities::inspect, crate::music::entities::edit,
        crate::music::entities::history::list, crate::music::entities::history::restore,
        crate::music::catalog::releases, crate::music::catalog::release, crate::music::catalog::tracks,
        crate::music::catalog::facets,
        crate::television::catalog::series, crate::television::catalog::facets, crate::television::catalog::detail,
        crate::television::catalog::episodes, crate::television::catalog::next,
        crate::television::catalog::watched,
        crate::television::queue::api::get, crate::television::queue::api::set,
        crate::television::queue::api::claim, crate::television::queue::api::attach, crate::television::queue::api::navigate,
        crate::television::expected::inspect, crate::television::expected::update,
        crate::television::orders::api::list, crate::television::orders::api::create,
        crate::television::orders::api::inspect, crate::television::orders::api::update,
        crate::television::orders::api::delete, crate::television::orders::api::select,
        crate::television::orders::api::members,
        crate::television::history::orders, crate::television::history::expected,
        crate::television::history::restore_order, crate::television::history::restore_expected,
        crate::television::matching::reviews, crate::television::matching::assign,
        crate::music::playlists::get, crate::music::playlists::update, crate::music::playlists::delete,
        crate::music::queue::get, crate::music::queue::set, crate::music::queue::navigate, crate::jobs::list,
        crate::imports::list, crate::imports::create, crate::imports::retry, crate::uploads::create, crate::uploads::append, crate::uploads::list, crate::uploads::inspect, crate::uploads::episode, crate::uploads::cancel
    )
)]
pub struct Document;

pub fn document() -> utoipa::openapi::OpenApi {
    Document::openapi()
}

#[utoipa::path(get, path = "/api/v1/openapi.json", operation_id = "openapi", responses((status = 200, body = Value)), security(()))]
pub async fn schema() -> Json<utoipa::openapi::OpenApi> {
    Json(document())
}
