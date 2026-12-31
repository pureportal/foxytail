use crate::AppState;
use utoipa_axum::{router::OpenApiRouter, routes};

pub(super) fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .merge(auth())
        .merge(integrations())
        .merge(music())
        .merge(pairing())
        .merge(artwork())
        .merge(auto_requests())
        .merge(books())
        .merge(collections())
        .merge(catalog())
        .merge(downloader())
        .merge(acquisition_import())
        .merge(television())
        .merge(metadata())
        .merge(franchises())
        .merge(imports())
        .merge(playback())
        .merge(movies())
        .merge(provider_operations())
        .merge(billing())
        .merge(naming())
        .merge(requests())
        .merge(recommendations())
        .merge(remote())
        .merge(notifications())
        .merge(following())
        .merge(mimorii())
        .merge(speech())
        .merge(balance())
        .merge(wanted())
        .merge(youtube())
        .merge(uploads())
        .merge(jobs())
}

fn auth() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::auth::create_account, crate::auth::accounts))
        .routes(routes!(
            crate::auth::accounts::update_account,
            crate::auth::accounts::delete_account
        ))
        .routes(routes!(
            crate::auth::avatar::update_account,
            crate::auth::avatar::remove_account
        ))
        .routes(routes!(crate::auth::accounts::clear_pin))
        .routes(routes!(
            crate::auth::avatar::inspect,
            crate::auth::avatar::update,
            crate::auth::avatar::remove
        ))
        .routes(routes!(crate::auth::me, crate::auth::access::update))
        .routes(routes!(crate::auth::lock))
        .routes(routes!(crate::oauth::tokens::create_access_token))
        .routes(routes!(crate::oauth::apps::list))
        .routes(routes!(crate::mcp::audit::list))
        .routes(routes!(crate::auth::unlock))
        .routes(routes!(crate::auth::access::lock))
        .routes(routes!(crate::auth::access::resume))
        .routes(routes!(
            crate::auth::viewers::list,
            crate::auth::viewers::choose
        ))
        .routes(routes!(crate::auth::access::approve))
        .routes(routes!(
            crate::auth::appearance::inspect,
            crate::auth::appearance::update
        ))
        .routes(routes!(crate::auth::set_pin))
        .routes(routes!(
            crate::auth::sign_in_providers::list,
            crate::auth::sign_in_providers::save
        ))
        .routes(routes!(crate::auth::sign_in_providers::remove))
}

fn integrations() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::integrations::submissions::review::inspect,
            crate::integrations::submissions::review::cancel
        ))
        .routes(routes!(crate::integrations::downloads::queue))
        .routes(routes!(crate::integrations::downloads::action))
        .routes(routes!(
            crate::integrations::configuration::list,
            crate::integrations::configuration::create
        ))
        .routes(routes!(
            crate::integrations::configuration::update,
            crate::integrations::configuration::delete
        ))
        .routes(routes!(crate::integrations::indexer::capabilities))
        .routes(routes!(crate::integrations::configuration::set_enabled))
        .routes(routes!(crate::integrations::diagnostics::start))
        .routes(routes!(crate::integrations::indexer::submit))
        .routes(routes!(crate::integrations::indexer::search::pages::next))
        .routes(routes!(crate::integrations::indexer::search))
        .routes(routes!(crate::integrations::indexer::searches::list))
        .routes(routes!(crate::integrations::indexer::browse::list))
        .routes(routes!(
            crate::integrations::indexer::monitor::inspect,
            crate::integrations::indexer::monitor::update
        ))
        .routes(routes!(crate::integrations::indexer::priority::update))
}

fn music() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::music::catalog::releases))
        .routes(routes!(crate::music::catalog::facets))
        .routes(routes!(crate::music::catalog::release))
        .routes(routes!(crate::music::catalog::tracks))
        .routes(routes!(crate::music::catalog::artists))
        .routes(routes!(crate::music::catalog::artist))
        .routes(routes!(
            crate::music::entities::inspect,
            crate::music::entities::edit
        ))
        .routes(routes!(crate::music::entities::history::list))
        .routes(routes!(crate::music::entities::history::restore))
        .routes(routes!(crate::music::queue::get, crate::music::queue::set))
        .routes(routes!(crate::music::queue::navigate))
        .routes(routes!(crate::music::queue::tracks::list))
        .routes(routes!(
            crate::music::playlists::create,
            crate::music::playlists::browse::list
        ))
        .routes(routes!(
            crate::music::playlists::get,
            crate::music::playlists::update,
            crate::music::playlists::delete
        ))
}

fn pairing() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::pairing::authorization::decide))
        .routes(routes!(crate::pairing::authorization::review))
        .routes(routes!(crate::pairing::invitations::create))
        .routes(routes!(crate::pairing::invitations::claim))
        .routes(routes!(
            crate::pairing::invitations::inspect,
            crate::pairing::invitations::cancel
        ))
        .routes(routes!(crate::pairing::approve))
        .routes(routes!(crate::pairing::cancel))
        .routes(routes!(crate::pairing::challenge))
        .routes(routes!(
            crate::pairing::settings::current,
            crate::pairing::settings::report
        ))
        .routes(routes!(crate::pairing::devices))
        .routes(routes!(
            crate::pairing::revoke,
            crate::pairing::configuration::update
        ))
        .routes(routes!(
            crate::pairing::settings::inspect,
            crate::pairing::settings::update
        ))
        .routes(routes!(crate::pairing::history::list))
        .routes(routes!(
            crate::pairing::policy::inspect,
            crate::pairing::policy::update
        ))
}

fn artwork() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::artwork::refresh::refresh_all))
        .routes(routes!(crate::artwork::images::candidates))
        .routes(routes!(crate::artwork::images::choose))
        .routes(routes!(crate::artwork::images::remove))
        .routes(routes!(crate::artwork::refresh::refresh_one))
        .routes(routes!(
            crate::artwork::selection::inspect,
            crate::artwork::selection::select
        ))
        .routes(routes!(crate::artwork::images::upload))
        .routes(routes!(
            crate::artwork::refresh::inspect,
            crate::artwork::refresh::update
        ))
}

fn auto_requests() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::auto_requests::inspect,
            crate::auto_requests::update
        ))
        .routes(routes!(crate::auto_requests::franchises::update))
}

fn books() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::books::catalog::series))
        .routes(routes!(crate::books::catalog::list))
        .routes(routes!(crate::books::catalog::facets))
        .routes(routes!(crate::books::catalog::detail))
        .routes(routes!(
            crate::books::reading::save_progress,
            crate::books::reading::clear_progress
        ))
        .routes(routes!(crate::books::assistant::ask))
        .routes(routes!(crate::books::assistant::answer))
        .routes(routes!(crate::books::text::text))
}

fn collections() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::collections::api::list,
            crate::collections::api::create
        ))
        .routes(routes!(crate::collections::api::choices))
        .routes(routes!(
            crate::collections::api::rename,
            crate::collections::api::delete
        ))
        .routes(routes!(
            crate::collections::entries::get,
            crate::collections::entries::edit
        ))
        .routes(routes!(
            crate::collections::watchlist::list,
            crate::collections::watchlist::save
        ))
}

fn catalog() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::catalog::continue_watching::list))
        .routes(routes!(crate::catalog::continue_watching::dismiss))
        .routes(routes!(crate::home::new_episodes::list))
        .routes(routes!(crate::people::search))
        .routes(routes!(crate::people::get))
        .routes(routes!(crate::home::inspect, crate::home::update))
        .routes(routes!(crate::catalog::disks::inspect))
        .routes(routes!(crate::catalog::disks::folders))
        .routes(routes!(crate::catalog::browse::items))
        .routes(routes!(crate::catalog::item, crate::catalog::edit_item))
        .routes(routes!(
            crate::catalog::favorite,
            crate::catalog::unfavorite
        ))
        .routes(routes!(crate::catalog::watched))
        .routes(routes!(
            crate::catalog::layout::create,
            crate::catalog::libraries::list
        ))
        .routes(routes!(
            crate::catalog::deletion::delete,
            crate::catalog::libraries::update
        ))
        .routes(routes!(crate::catalog::layout::add_root))
        .routes(routes!(crate::catalog::libraries::remove_folder))
        .routes(routes!(crate::catalog::import::import))
        .routes(routes!(crate::catalog::scan))
        .routes(routes!(
            crate::catalog::schedule::inspect,
            crate::catalog::schedule::update
        ))
        .routes(routes!(crate::catalog::title_state::movie))
        .routes(routes!(
            crate::catalog::removed_titles::count,
            crate::catalog::removed_titles::purge
        ))
        .routes(routes!(crate::catalog::title_state::series))
}

fn downloader() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::downloader::settings::reconnect))
        .routes(routes!(crate::downloader::settings::update_space))
        .routes(routes!(
            crate::downloader::settings::view,
            crate::downloader::settings::update
        ))
}

fn acquisition_import() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(crate::acquisition_import::review::inspect))
}

fn television() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::television::orders::api::inspect,
            crate::television::orders::api::update,
            crate::television::orders::api::delete
        ))
        .routes(routes!(crate::television::history::orders))
        .routes(routes!(crate::television::history::restore_order))
        .routes(routes!(crate::television::catalog::watched))
        .routes(routes!(crate::television::catalog::season_watched))
        .routes(routes!(crate::television::matching::assign))
        .routes(routes!(crate::television::catalog::series))
        .routes(routes!(crate::television::catalog::facets))
        .routes(routes!(crate::television::matching::reviews))
        .routes(routes!(crate::television::catalog::detail))
        .routes(routes!(crate::television::catalog::episodes))
        .routes(routes!(
            crate::television::expected::inspect,
            crate::television::expected::update
        ))
        .routes(routes!(crate::television::history::expected))
        .routes(routes!(crate::television::catalog::next))
        .routes(routes!(crate::television::orders::api::select))
        .routes(routes!(crate::television::orders::api::members))
        .routes(routes!(
            crate::television::orders::api::list,
            crate::television::orders::api::create
        ))
        .routes(routes!(crate::television::history::restore_expected))
        .routes(routes!(crate::television::queue::api::attach))
        .routes(routes!(crate::television::queue::api::claim))
        .routes(routes!(
            crate::television::queue::api::get,
            crate::television::queue::api::set
        ))
        .routes(routes!(crate::television::queue::api::navigate))
}

fn metadata() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::metadata::discover::browse))
        .routes(routes!(crate::metadata::discover::genres))
        .routes(routes!(crate::metadata::provider::fetch))
        .routes(routes!(crate::metadata::inspect))
        .routes(routes!(crate::metadata::history))
        .routes(routes!(crate::metadata::reset_override))
        .routes(routes!(crate::metadata::provider::refresh))
        .routes(routes!(crate::metadata::restore))
        .routes(routes!(
            crate::metadata::policy::inspect,
            crate::metadata::policy::update
        ))
        .routes(routes!(crate::metadata::provider::manifests))
        .routes(routes!(crate::metadata::provider::credits))
        .routes(routes!(
            crate::metadata::ratings::links::inspect,
            crate::metadata::ratings::links::update,
            crate::metadata::ratings::links::automatic
        ))
        .routes(routes!(crate::metadata::search::request))
        .routes(routes!(crate::metadata::discover::details))
        .routes(routes!(crate::metadata::discover::people::details))
        .routes(routes!(crate::metadata::search::providers))
        .routes(routes!(crate::metadata::search::start))
}

fn franchises() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::franchises::api::list))
        .routes(routes!(crate::franchises::api::detail))
}

fn imports() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::imports::list, crate::imports::create))
        .routes(routes!(crate::imports::retry))
}

fn playback() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::playback::languages::api::remember))
        .routes(routes!(crate::playback::tracks::list))
        .routes(routes!(
            crate::segments::correction::save,
            crate::segments::correction::discard
        ))
        .routes(routes!(
            crate::playback::languages::api::movie,
            crate::playback::languages::api::forget_movie
        ))
        .routes(routes!(crate::playback::offline::prepare))
        .routes(routes!(crate::playback::offline::sync::sync))
        .routes(routes!(crate::playback::offline::remove))
        .routes(routes!(crate::playback::offline::complete))
        .routes(routes!(crate::playback::plan))
        .routes(routes!(crate::playback::create))
        .routes(routes!(crate::playback::cancel))
        .routes(routes!(crate::playback::progress))
        .routes(routes!(crate::playback::renew))
        .routes(routes!(crate::playback::activity::api::history))
        .routes(routes!(
            crate::playback::languages::api::series,
            crate::playback::languages::api::forget_series
        ))
        .routes(routes!(
            crate::playback::cache::settings::inspect,
            crate::playback::cache::settings::update
        ))
        .routes(routes!(
            crate::playback::languages::api::inspect,
            crate::playback::languages::api::update
        ))
        .routes(routes!(crate::playback::activity::api::streams))
}

fn movies() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::movies::matching::assign))
        .routes(routes!(crate::movies::catalog::list))
        .routes(routes!(crate::movies::catalog::facets))
        .routes(routes!(crate::movies::matching::reviews))
        .routes(routes!(crate::movies::catalog::detail))
        .routes(routes!(crate::movies::catalog::select_edition))
        .routes(routes!(crate::movies::deletion::remove_all))
        .routes(routes!(crate::movies::deletion::remove_one))
        .routes(routes!(crate::movies::playback::resolve))
        .routes(routes!(crate::movies::catalog::versions))
}

fn provider_operations() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(
        crate::provider_operations::get_job,
        crate::provider_operations::cancel_job
    ))
}

fn billing() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::billing::api::import_licence))
        .routes(routes!(crate::billing::api::checkout))
        .routes(routes!(crate::billing::api::checkout_progress))
        .routes(routes!(crate::billing::api::inspect))
        .routes(routes!(crate::billing::api::refresh))
        .routes(routes!(crate::billing::api::restore))
        .routes(routes!(crate::billing::api::play_purchase_ids))
}

fn naming() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::naming::update))
        .routes(routes!(crate::naming::preview))
        .routes(routes!(crate::naming::inspect))
}

fn requests() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::requests::policy::profiles::list))
        .routes(routes!(
            crate::requests::policy::api::inspect_policy,
            crate::requests::policy::api::update_policy
        ))
        .routes(routes!(crate::requests::create, crate::requests::list))
        .routes(routes!(crate::requests::policy::api::inspect_usage))
        .routes(routes!(crate::requests::summary))
        .routes(routes!(crate::requests::detail))
        .routes(routes!(crate::requests::approve))
        .routes(routes!(crate::requests::cancel))
        .routes(routes!(crate::requests::reject))
        .routes(routes!(crate::requests::retry))
}

fn recommendations() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::recommendations::api::ask))
        .routes(routes!(crate::recommendations::api::answer))
}

fn remote() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::remote::receivers, crate::remote::receive))
        .routes(routes!(crate::remote::report))
        .routes(routes!(crate::remote::send))
}

fn notifications() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::notifications::list))
        .routes(routes!(crate::notifications::mark_read))
        .routes(routes!(
            crate::notifications::inspect_choices,
            crate::notifications::update_choices
        ))
        .routes(routes!(crate::notifications::push::options))
        .routes(routes!(
            crate::notifications::push::subscribe,
            crate::notifications::push::unsubscribe
        ))
        .routes(routes!(
            crate::notifications::push::google::inspect,
            crate::notifications::push::google::update,
            crate::notifications::push::google::remove
        ))
}

fn following() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::following::list, crate::following::follow))
        .routes(routes!(crate::following::unfollow))
        .routes(routes!(crate::following::upcoming::list))
}

fn mimorii() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(
        crate::mimorii::inspect,
        crate::mimorii::enroll,
        crate::mimorii::preferences,
        crate::mimorii::disconnect
    ))
}

fn speech() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::speech::api::update))
        .routes(routes!(crate::speech::api::warmup))
}

fn balance() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::balance::api::inspect,
            crate::balance::api::update
        ))
        .routes(routes!(crate::balance::api::preview))
        .routes(routes!(crate::balance::api::start))
        .routes(routes!(crate::balance::api::stop))
}

fn wanted() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(crate::wanted::inspect, crate::wanted::update))
}

fn youtube() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(
            crate::youtube::setup::inspect,
            crate::youtube::setup::update,
            crate::youtube::setup::remove
        ))
        .routes(routes!(
            crate::youtube::account::inspect,
            crate::youtube::account::sign_out
        ))
        .routes(routes!(crate::youtube::channels::detail))
        .routes(routes!(crate::youtube::channels::playlists))
        .routes(routes!(crate::youtube::channels::subscribe))
        .routes(routes!(crate::youtube::channels::videos))
        .routes(routes!(crate::youtube::browse::playlist))
        .routes(routes!(crate::youtube::account::start))
        .routes(routes!(crate::youtube::account::cancel))
        .routes(routes!(crate::youtube::account::poll))
        .routes(routes!(crate::youtube::browse::subscriptions))
        .routes(routes!(crate::youtube::browse::feed))
        .routes(routes!(crate::youtube::browse::history))
        .routes(routes!(crate::youtube::browse::home))
        .routes(routes!(crate::youtube::browse::library))
        .routes(routes!(crate::youtube::browse::search))
        .routes(routes!(crate::youtube::watch::detail))
        .routes(routes!(
            crate::youtube::watch::save_progress,
            crate::youtube::watch::dismiss_progress
        ))
        .routes(routes!(crate::youtube::watch::rate))
}

fn uploads() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(crate::uploads::create, crate::uploads::list))
        .routes(routes!(crate::uploads::inspect, crate::uploads::cancel))
        .routes(routes!(crate::uploads::episode))
}

fn jobs() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(crate::jobs::list))
}
