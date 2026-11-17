use std::{fs::File, time::Duration};
use tauri::{
    AppHandle, Manager, State,
    utils::{config::BundleType, platform::bundle_type},
};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;
use url::Url;

#[derive(Default)]
pub struct AppUpdates(Mutex<Option<PendingUpdate>>);

struct PendingUpdate {
    origin: Url,
    update: Update,
    bytes: Option<Vec<u8>>,
    _lock: File,
}

fn installer_kind() -> Result<&'static str, String> {
    match bundle_type() {
        Some(BundleType::Nsis) => Ok("nsis"),
        Some(BundleType::Msi) => Ok("msi"),
        _ => Err("Updates require an installed Windows release.".into()),
    }
}

fn server_origin(value: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|_| "Invalid update server.")?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("The update server must use HTTPS without credentials or a path.".into());
    }
    Ok(url)
}

fn validate_download(
    origin: &Url,
    url: &Url,
    installer: &str,
    version: &str,
    size: u64,
) -> Result<(), String> {
    let expected = format!("/api/v1/app-updates/windows/{installer}/{version}/installer");
    if url.origin() != origin.origin()
        || url.path() != expected
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !(1..=512 * 1024 * 1024).contains(&size)
    {
        return Err("The server returned an invalid update. Check for updates again.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn windows_updates_available() -> bool {
    !cfg!(debug_assertions)
        && cfg!(target_arch = "x86_64")
        && installer_kind().is_ok()
        && option_env!("FOXYTAIL_UPDATER_PUBLIC_KEY").is_some_and(|value| !value.trim().is_empty())
}

#[tauri::command]
pub async fn check_windows_update(
    app: AppHandle,
    origin: String,
    authorization: String,
    state: State<'_, AppUpdates>,
) -> Result<Option<String>, String> {
    if !windows_updates_available() {
        return Err("Updates require an installed Windows release.".into());
    }
    let origin = server_origin(&origin)?;
    let installer = installer_kind()?;
    let mut pending = state.0.lock().await;
    if let Some(existing) = pending.as_ref()
        && existing.origin == origin
        && existing.bytes.is_some()
    {
        return Ok(Some(existing.update.version.clone()));
    }
    *pending = None;
    let directory = app
        .path()
        .app_cache_dir()
        .map_err(|_| "Update storage is unavailable.")?;
    std::fs::create_dir_all(&directory).map_err(|_| "Could not create update storage.")?;
    let lock = File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(directory.join("update.lock"))
        .map_err(|_| "Could not lock update storage.")?;
    lock.try_lock()
        .map_err(|_| "Another Foxytail window is updating. Try again after it finishes.")?;
    let endpoint = origin
        .join(&format!("/api/v1/app-updates/windows/{installer}"))
        .map_err(|_| "Invalid update server.")?;
    let update = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|_| "Invalid update server.")?
        .header("Authorization", authorization)
        .map_err(|_| "Sign in again to check for updates.")?
        .timeout(Duration::from_secs(30))
        .configure_client(|client| client.https_only(true))
        .build()
        .map_err(|_| "Could not initialize updates.")?
        .check()
        .await
        .map_err(|_| "Could not check for updates. Check the connection.")?;
    let Some(mut update) = update else {
        return Ok(None);
    };
    let size = update
        .raw_json
        .get("size")
        .and_then(|value| value.as_u64())
        .ok_or("The update size is missing.")?;
    validate_download(
        &origin,
        &update.download_url,
        installer,
        &update.version,
        size,
    )?;
    update.timeout = Some(Duration::from_secs(600));
    let version = update.version.clone();
    *pending = Some(PendingUpdate {
        origin,
        update,
        bytes: None,
        _lock: lock,
    });
    Ok(Some(version))
}

#[tauri::command]
pub async fn download_windows_update(
    origin: String,
    authorization: String,
    state: State<'_, AppUpdates>,
) -> Result<(), String> {
    let origin = server_origin(&origin)?;
    let mut guard = state
        .0
        .try_lock()
        .map_err(|_| "An update is already in progress.")?;
    let pending = guard
        .as_mut()
        .filter(|pending| pending.origin == origin)
        .ok_or("Check for updates again.")?;
    if pending.bytes.is_some() {
        return Ok(());
    }
    pending.update.headers.insert(
        "Authorization",
        authorization
            .parse()
            .map_err(|_| "Sign in again to download updates.")?,
    );
    let bytes = pending.update.download(|_, _| {}, || {}).await
        .map_err(|_| "The update could not be downloaded or its signature is invalid. Check for updates again.")?;
    if pending
        .update
        .raw_json
        .get("size")
        .and_then(|value| value.as_u64())
        != Some(bytes.len() as u64)
    {
        return Err("The update download is incomplete. Check for updates again.".into());
    }
    pending.bytes = Some(bytes);
    Ok(())
}

#[tauri::command]
pub async fn install_windows_update(
    origin: String,
    state: State<'_, AppUpdates>,
) -> Result<(), String> {
    let origin = server_origin(&origin)?;
    if crate::player::is_running()? {
        return Err("Stop playback before installing the update.".into());
    }
    let mut guard = state
        .0
        .try_lock()
        .map_err(|_| "An update is already in progress.")?;
    let pending = guard
        .as_mut()
        .filter(|pending| pending.origin == origin)
        .ok_or("Check for updates again.")?;
    let bytes = pending
        .bytes
        .take()
        .ok_or("Download the update before installing it.")?;
    let update = pending.update.clone();
    tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|_| "The installer could not start. Check for updates again.")?
        .map_err(|_| "The installer could not start. Check for updates again.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_noncanonical_origins() {
        assert!(server_origin("https://media.example").is_ok());
        for value in [
            "http://media.example",
            "https://user:secret@media.example",
            "https://media.example/path",
            "https://media.example?key=secret",
        ] {
            assert!(server_origin(value).is_err());
        }
    }

    #[test]
    fn download_stays_on_the_server_and_matching_installer() {
        let origin = server_origin("https://media.example").unwrap();
        let path = "/api/v1/app-updates/windows/nsis/0.9.0/installer";
        assert!(
            validate_download(&origin, &origin.join(path).unwrap(), "nsis", "0.9.0", 100).is_ok()
        );
        for url in [
            format!("https://other.example{path}"),
            format!("https://media.example{path}?token=secret"),
            "https://media.example/api/v1/app-updates/windows/msi/0.9.0/installer".into(),
        ] {
            assert!(
                validate_download(&origin, &Url::parse(&url).unwrap(), "nsis", "0.9.0", 100)
                    .is_err()
            );
        }
        assert!(
            validate_download(&origin, &origin.join(path).unwrap(), "nsis", "0.9.0", 0).is_err()
        );
    }
}
