#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod ambient;
mod app_update;
mod browser_sign_in;
mod credentials;
mod discovery;
mod external_link;
mod follow;
mod offline;
mod player;
mod server_url;
mod theme_export;
use tauri::{Manager, State};

const BROWSER_ARGUMENTS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-background-media-suspend";

#[tauri::command]
async fn load_player(
    origin: String,
    media_url: String,
    session_id: uuid::Uuid,
    state: State<'_, player::Player>,
) -> Result<(), String> {
    state.load(origin, media_url, session_id).await
}
#[tauri::command]
async fn control_player(
    session_id: uuid::Uuid,
    action: String,
    position: Option<f64>,
    state: State<'_, player::Player>,
) -> Result<(), String> {
    state.control(session_id, action, position).await
}
#[tauri::command]
async fn player_snapshot(
    session_id: uuid::Uuid,
    state: State<'_, player::Player>,
) -> Result<player::Snapshot, String> {
    state.snapshot(session_id).await
}
fn main() {
    let mut context = tauri::generate_context!();
    context.config_mut().plugins.0.insert(
        "updater".into(),
        serde_json::json!({
            "pubkey": option_env!("FOXYTAIL_UPDATER_PUBLIC_KEY").unwrap_or_default().trim(),
            "requireSignedVersion": true,
            "windows": { "installMode": "passive" }
        }),
    );
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_update::AppUpdates::default())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .manage(player::Player::default())
        .manage(discovery::Discovery::default())
        .manage(follow::Follower::default())
        .invoke_handler(tauri::generate_handler![
            app_update::windows_updates_available,
            app_update::check_windows_update,
            app_update::download_windows_update,
            app_update::install_windows_update,
            theme_export::export_theme,
            browser_sign_in::authorize_in_browser,
            credentials::save_credential,
            credentials::replace_credential,
            credentials::read_credential,
            credentials::forget_credential,
            discovery::discover_servers,
            discovery::cancel_server_discovery,
            load_player,
            control_player,
            player_snapshot,
            follow::follow_pointer,
            follow::stop_following,
            offline::offline_entries,
            offline::offline_settings,
            offline::offline_update_settings,
            offline::offline_storage,
            offline::offline_save,
            offline::offline_pause,
            offline::offline_remove,
            offline::offline_update,
            offline::offline_source,
            ambient::ambient_settings,
            ambient::ambient_configure,
            ambient::ambient_discover,
            ambient::ambient_inspect,
            ambient::ambient_paint,
            ambient::ambient_stats,
            ambient::ambient_reach
        ])
        .setup(|app| {
            app.manage(offline::Offline::load(app.handle())?);
            let development_origin = if cfg!(debug_assertions) {
                app.config().build.dev_url.as_ref().map(url::Url::origin)
            } else {
                None
            };
            let handle = app.handle().clone();
            let browser_arguments = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
                .map_or_else(
                    |_| BROWSER_ARGUMENTS.to_owned(),
                    |extra| format!("{BROWSER_ARGUMENTS} {extra}"),
                );
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("Foxytail")
            .inner_size(1280., 800.)
            .min_inner_size(480., 320.)
            .decorations(false)
            .shadow(false)
            .additional_browser_args(&browser_arguments)
            .disable_drag_drop_handler()
            .on_navigation(move |url| {
                url.username().is_empty()
                    && url.password().is_none()
                    && (development_origin
                        .as_ref()
                        .is_some_and(|origin| url.origin() == *origin)
                        || (url.port().is_none()
                            && ((url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                                || (matches!(url.scheme(), "http" | "https")
                                    && url.host_str() == Some("tauri.localhost")))))
            })
            .on_new_window(move |url, features| {
                if follow::requested(&url) {
                    follow::open(&handle, url, features)
                } else {
                    external_link::open(&handle, url)
                }
            })
            .build()?;
            app.manage(ambient::Ambient::load(
                app.handle(),
                window.hwnd()?.0 as isize,
            )?);
            let discovery = app.state::<discovery::Discovery>().inner().clone();
            let app_handle = app.handle().clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed)
                    && let Err(error) = discovery.cancel()
                {
                    eprintln!("{error}");
                }
                if matches!(event, tauri::WindowEvent::Destroyed)
                    && let Err(error) = follow::close(&app_handle)
                {
                    eprintln!("{error}");
                }
                if matches!(event, tauri::WindowEvent::Destroyed)
                    && let Err(error) = player::stop_process()
                {
                    eprintln!("{error}");
                }
            });
            Ok(())
        })
        .run(context)
        .expect("Application could not start");
}
