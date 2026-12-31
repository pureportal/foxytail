use keyring_core::{CredentialStore, Entry, Error};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Arc;

const MAX_CREDENTIAL_BYTES: usize = 4096;
const INVALID_CREDENTIAL: &str = "Invalid device credential";

fn credential_store_lock() -> Result<std::fs::File, String> {
    let root = std::env::var_os("LOCALAPPDATA").ok_or("Credential store unavailable")?;
    let root = std::path::PathBuf::from(root).join("Foxytail");
    std::fs::create_dir_all(&root).map_err(|_| "Credential store unavailable")?;
    let file = std::fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(root.join("credentials.lock"))
        .map_err(|_| "Credential store unavailable")?;
    file.lock().map_err(|_| "Credential store unavailable")?;
    Ok(file)
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Credential {
    origin: String,
    token: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SessionCredential {
    client_id: String,
    server_id: String,
    session_id: String,
    access_token: String,
    refresh_token: String,
    access_expires_at: String,
    refresh_expires_at: String,
    server_time: String,
    #[serde(default, deserialize_with = "deserialize_refresh_request_id")]
    refresh_request_id: Option<String>,
}

fn deserialize_refresh_request_id<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    String::deserialize(deserializer).map(Some)
}

fn is_canonical_uuid(value: &str) -> bool {
    uuid::Uuid::parse_str(value).is_ok_and(|id| id.to_string() == value)
}

fn is_lower_hex_token(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|character| character.is_ascii_digit() || (b'a'..=b'f').contains(&character))
}

fn validate_credential(server_id: &str, token: &str) -> Result<(), String> {
    if token.len() > MAX_CREDENTIAL_BYTES {
        return Err(INVALID_CREDENTIAL.into());
    }
    let credential: SessionCredential =
        serde_json::from_str(token).map_err(|_| INVALID_CREDENTIAL)?;
    if credential.client_id != crate::browser_sign_in::CLIENT_ID
        || credential.server_id != server_id
        || !is_canonical_uuid(&credential.server_id)
        || !is_canonical_uuid(&credential.session_id)
        || !is_lower_hex_token(&credential.access_token)
        || !is_lower_hex_token(&credential.refresh_token)
        || credential
            .refresh_request_id
            .as_deref()
            .is_some_and(|id| !is_canonical_uuid(id))
    {
        return Err(INVALID_CREDENTIAL.into());
    }
    let access_expires_at = chrono::DateTime::parse_from_rfc3339(&credential.access_expires_at)
        .map_err(|_| INVALID_CREDENTIAL)?;
    let refresh_expires_at = chrono::DateTime::parse_from_rfc3339(&credential.refresh_expires_at)
        .map_err(|_| INVALID_CREDENTIAL)?;
    let server_time = chrono::DateTime::parse_from_rfc3339(&credential.server_time)
        .map_err(|_| INVALID_CREDENTIAL)?;
    if access_expires_at <= server_time || refresh_expires_at < access_expires_at {
        return Err(INVALID_CREDENTIAL.into());
    }
    Ok(())
}

fn credential_entry(server_id: &str, origin: &str) -> Result<(Entry, String), String> {
    if !is_canonical_uuid(server_id) {
        return Err("Invalid server identity".into());
    }
    let url = url::Url::parse(origin).map_err(|_| "Invalid server origin")?;
    let loopback_development = cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || loopback_development)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("Invalid server origin".into());
    }
    let origin = url.origin().ascii_serialization();
    let address: String = Sha256::digest(origin.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let store: Arc<CredentialStore> =
        windows_native_keyring_store::Store::new().map_err(|_| "Credential store unavailable")?;
    let entry = Entry::new_in_store(&store, "Foxytail", &format!("{server_id}:{address}"))
        .map_err(|_| "Credential store unavailable")?;
    Ok((entry, origin))
}

fn store_credential(entry: &Entry, origin: String, token: String) -> Result<(), String> {
    entry
        .set_password(
            &serde_json::to_string(&Credential { origin, token })
                .map_err(|_| INVALID_CREDENTIAL)?,
        )
        .map_err(|_| "Credential could not be stored".into())
}

fn stored_credential(
    entry: &Entry,
    server_id: &str,
    origin: &str,
) -> Result<Option<String>, String> {
    let saved = match entry.get_password() {
        Ok(value) => value,
        Err(Error::NoEntry) => return Ok(None),
        Err(_) => return Err("Credential could not be read".into()),
    };
    let saved: Credential = serde_json::from_str(&saved).map_err(|_| INVALID_CREDENTIAL)?;
    if saved.origin != origin {
        return Err("Server origin changed".into());
    }
    validate_credential(server_id, &saved.token)?;
    Ok(Some(saved.token))
}

#[tauri::command]
pub fn save_credential(server_id: String, origin: String, token: String) -> Result<(), String> {
    let _operation = credential_store_lock()?;
    let (entry, origin) = credential_entry(&server_id, &origin)?;
    validate_credential(&server_id, &token)?;
    store_credential(&entry, origin, token)
}

#[tauri::command]
pub fn replace_credential(
    server_id: String,
    origin: String,
    expected: String,
    token: String,
) -> Result<bool, String> {
    let _operation = credential_store_lock()?;
    let (entry, origin) = credential_entry(&server_id, &origin)?;
    validate_credential(&server_id, &token)?;
    let saved = stored_credential(&entry, &server_id, &origin)?;
    if saved.as_deref() != Some(expected.as_str()) {
        return Ok(false);
    }
    store_credential(&entry, origin, token)?;
    Ok(true)
}

#[tauri::command]
pub fn read_credential(server_id: String, origin: String) -> Result<Option<String>, String> {
    let _operation = credential_store_lock()?;
    let (entry, origin) = credential_entry(&server_id, &origin)?;
    stored_credential(&entry, &server_id, &origin)
}

#[tauri::command]
pub fn forget_credential(server_id: String, origin: String) -> Result<(), String> {
    let _operation = credential_store_lock()?;
    let (entry, _) = credential_entry(&server_id, &origin)?;
    match entry.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(_) => Err("Credential could not be removed".into()),
    }
}

#[cfg(test)]
mod tests;
