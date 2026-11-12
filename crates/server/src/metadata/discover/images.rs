use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations,
    metadata::providers::{ANILIST_BANNERS, ANILIST_COVERS},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const IMAGE_SIZES: [&str; 5] = ["w185", "w342", "w500", "w780", "w1280"];
const IMAGE_LIMIT: u64 = 8 * 1024 * 1024;

pub(crate) fn valid_image_file(name: &str) -> bool {
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    matches!(extension, "jpg" | "png" | "webp")
        && !stem.is_empty()
        && stem.len() <= 80
        && stem
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn source(size: &str, file: &str) -> String {
    if let Some(cover) = file
        .strip_prefix("openlibrary-")
        .and_then(|name| name.strip_suffix(".jpg"))
        .filter(|id| id.bytes().all(|byte| byte.is_ascii_digit()))
    {
        let variant = if size == "w185" { "M" } else { "L" };
        format!("https://covers.openlibrary.org/b/id/{cover}-{variant}.jpg")
    } else if let Some(name) = file.strip_prefix("anilist-banner-") {
        format!("{ANILIST_BANNERS}{name}")
    } else if let Some(name) = file.strip_prefix("anilist-") {
        format!("{ANILIST_COVERS}{name}")
    } else if let Some(group) = file
        .strip_prefix("caa-")
        .and_then(|name| name.strip_suffix(".jpg"))
        .filter(|id| Uuid::parse_str(id).is_ok())
    {
        let variant = if size == "w185" { "250" } else { "500" };
        format!("https://coverartarchive.org/release-group/{group}/front-{variant}")
    } else {
        format!("https://image.tmdb.org/t/p/{size}/{file}")
    }
}

async fn download_image(size: &str, file: &str) -> anyhow::Result<Vec<u8>> {
    let mut source = url::Url::parse(&source(size, file))?;
    let mut redirects = 0;
    let mut response = loop {
        let origin = source.origin().ascii_serialization();
        let (client, mut url) = integrations::client(&origin, false).await?;
        url.set_path(source.path());
        url.set_query(source.query());
        let response = client.get(url).send().await?;
        if !response.status().is_redirection() {
            break response;
        }
        redirects += 1;
        anyhow::ensure!(redirects <= 3, "Too many artwork redirects");
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| anyhow::anyhow!("Artwork redirect without location"))?;
        source = source.join(location)?;
        anyhow::ensure!(
            source.scheme() == "https"
                && source.host_str().is_some_and(|host| {
                    host == "archive.org"
                        || host.ends_with(".archive.org")
                        || host == "covers.openlibrary.org"
                }),
            "Artwork redirect rejected"
        );
    };
    anyhow::ensure!(response.status().is_success(), "Artwork unavailable");
    anyhow::ensure!(
        response
            .content_length()
            .is_none_or(|length| length <= IMAGE_LIMIT),
        "Artwork too large"
    );
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        anyhow::ensure!(
            (bytes.len() + chunk.len()) as u64 <= IMAGE_LIMIT,
            "Artwork too large"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn store_image(directory: &std::path::Path, path: &std::path::Path, bytes: &[u8]) {
    let temporary = directory.join(format!(".{}.partial", Uuid::new_v4()));
    let stored = async {
        tokio::fs::create_dir_all(directory).await?;
        tokio::fs::write(&temporary, bytes).await?;
        tokio::fs::rename(&temporary, path).await
    }
    .await;
    if stored.is_err() {
        tracing::warn!(
            error_code = "discover_image_cache_failed",
            "Artwork not cached"
        );
        let _ = tokio::fs::remove_file(&temporary).await;
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverImage {
    pub data_url: String,
}

#[utoipa::path(get, path = "/api/v1/discover/images/{size}/{file}", operation_id = "discover_image", tag = "requests", params(("size" = String, Path), ("file" = String, Path)), responses((status = 200, body = DiscoverImage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn image(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((size, file)): Path<(String, String)>,
) -> ApiResult<Response> {
    auth::authenticate(&state, &headers).await?;
    if !IMAGE_SIZES.contains(&size.as_str()) || !valid_image_file(&file) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let directory = state.config.data_root.join("discover-images").join(&size);
    let path = directory.join(&file);
    let days = crate::artwork::refresh::interval_days(&state).await?;
    let cached = match tokio::fs::metadata(&path).await {
        Ok(metadata) => {
            let age = metadata
                .modified()
                .ok()
                .and_then(|modified| modified.elapsed().ok())
                .unwrap_or_default();
            let fresh = days == 0 || age.as_secs() < u64::from(days.unsigned_abs()) * 86400;
            Some((tokio::fs::read(&path).await, fresh))
        }
        Err(_) => None,
    };
    let bytes = match cached {
        Some((Ok(bytes), true)) => bytes,
        cached => match download_image(&size, &file).await {
            Ok(bytes) => {
                store_image(&directory, &path, &bytes).await;
                bytes
            }
            Err(_) => match cached {
                Some((Ok(bytes), false)) => bytes,
                _ => {
                    return Err(ApiError(
                        StatusCode::BAD_GATEWAY,
                        "provider_artwork_unavailable",
                    ));
                }
            },
        },
    };
    let content_type = match file.rsplit_once('.').map(|(_, extension)| extension) {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    };
    let body = DiscoverImage {
        data_url: format!(
            "data:{content_type};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ),
    };
    Ok((
        [(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, max-age=2592000, immutable"),
        )],
        Json(body),
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_plain_image_file_names() {
        assert!(valid_image_file("a1_B-2.jpg"));
        for name in ["../a.jpg", "a.exe", ".jpg", "a/b.jpg", "a.jpg?x=1"] {
            assert!(!valid_image_file(name), "{name}");
        }
    }

    #[test]
    fn provider_artwork_resolves_to_its_origin() {
        assert_eq!(
            source("w1280", "anilist-banner-105778-pp.jpg"),
            format!("{ANILIST_BANNERS}105778-pp.jpg")
        );
        assert_eq!(
            source("w342", "anilist-bx1-a.jpg"),
            format!("{ANILIST_COVERS}bx1-a.jpg")
        );
        assert_eq!(
            source("w185", "openlibrary-12.jpg"),
            "https://covers.openlibrary.org/b/id/12-M.jpg"
        );
        assert_eq!(
            source("w500", "abc.jpg"),
            "https://image.tmdb.org/t/p/w500/abc.jpg"
        );
    }
}
