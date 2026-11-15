mod response;

use super::{
    providers::{self, Reference},
    transport,
};
use crate::{
    AppState,
    artwork::models::ArtworkCredit,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
};
use axum::http::StatusCode;
use response::json_response;
use serde_json::{Value, json};
use url::Url;

const INPUT_LIMIT: usize = 16 * 1024 * 1024;

pub(crate) struct Downloaded {
    pub bytes: Vec<u8>,
    pub backdrop: Option<Vec<u8>>,
    pub credit: ArtworkCredit,
}

fn unavailable() -> ApiError {
    ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_artwork")
}

fn storage_permitted(headers: &reqwest::header::HeaderMap) -> bool {
    headers.get_all("cache-control").iter().all(|header| {
        header.to_str().is_ok_and(|value| {
            value.split(',').all(|part| {
                !matches!(
                    part.split('=')
                        .next()
                        .unwrap_or("")
                        .trim()
                        .to_ascii_lowercase()
                        .as_str(),
                    "no-store" | "no-cache"
                )
            })
        })
    })
}

fn image_url(value: &str) -> ApiResult<Url> {
    if value.len() > 2048 {
        return Err(unavailable());
    }
    let url = Url::parse(value).map_err(|_| unavailable())?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(unavailable());
    }
    Ok(url)
}

fn tmdb_url(configuration: &Value, poster: &str, backdrop: bool) -> ApiResult<Url> {
    if !poster.starts_with('/')
        || poster[1..].contains('/')
        || !poster[1..]
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
        || !(poster.ends_with(".jpg") || poster.ends_with(".png"))
    {
        return Err(unavailable());
    }
    let (sizes, size) = if backdrop {
        ("backdrop_sizes", "original")
    } else {
        ("poster_sizes", "w500")
    };
    if !configuration["images"][sizes]
        .as_array()
        .is_some_and(|sizes| sizes.iter().any(|value| value == size))
    {
        return Err(unavailable());
    }
    let base = configuration["images"]["secure_base_url"]
        .as_str()
        .ok_or_else(unavailable)?;
    let mut url = image_url(base)?;
    if !url.path().ends_with('/') {
        return Err(unavailable());
    }
    url.set_path(&format!("{}{size}{poster}", url.path()));
    Ok(url)
}

async fn download(state: &AppState, integration: &Integration, mut url: Url) -> ApiResult<Vec<u8>> {
    for hop in 0..=4 {
        transport::wait_for_slot(state, integration).await?;
        let (client, _) = integrations::client(url.as_str(), false)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "blocked_artwork_destination"))?;
        let mut request = client.get(url.clone());
        if integration.kind == "musicbrainz" {
            request = request.header(
                "User-Agent",
                providers::user_agent(&integration.options)
                    .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "provider_contact_required"))?,
            );
        }
        let mut response = match request.send().await {
            Ok(response) => response,
            Err(_) => {
                transport::failure(state, integration, None).await?;
                return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
            }
        };
        if matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            if hop == 4 {
                return Err(unavailable());
            }
            let location = response
                .headers()
                .get("location")
                .and_then(|value| value.to_str().ok())
                .filter(|value| value.len() <= 2048)
                .ok_or_else(unavailable)?;
            url = image_url(url.join(location).map_err(|_| unavailable())?.as_str())?;
            continue;
        }
        transport::check_response(state, integration, &response).await?;
        if response.status().as_u16() != 200 {
            return Err(unavailable());
        }
        if !storage_permitted(response.headers()) {
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "artwork_storage_disallowed",
            ));
        }
        if response
            .content_length()
            .is_some_and(|size| size > INPUT_LIMIT as u64)
        {
            return Err(ApiError(StatusCode::BAD_GATEWAY, "artwork_too_large"));
        }
        let mut bytes = Vec::new();
        loop {
            let chunk = match response.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(_) => {
                    transport::failure(state, integration, None).await?;
                    return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
                }
            };
            if bytes.len().saturating_add(chunk.len()) > INPUT_LIMIT {
                return Err(ApiError(StatusCode::BAD_GATEWAY, "artwork_too_large"));
            }
            bytes.extend_from_slice(&chunk);
        }
        transport::success(state, integration).await?;
        return Ok(bytes);
    }
    Err(unavailable())
}

fn tmdb_credit(reference: &Reference, attribution: String) -> ArtworkCredit {
    ArtworkCredit {
        provider: "tmdb".into(),
        attribution,
        source_url: format!(
            "https://www.themoviedb.org/{}/{}",
            reference.entity, reference.id
        ),
        terms_url: "https://www.themoviedb.org/api-terms-of-use".into(),
    }
}

fn tmdb_reference(integration: &Integration, reference: &Reference) -> ApiResult<()> {
    if integration.kind != "tmdb" || !matches!(reference.entity.as_str(), "movie" | "tv") {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_artwork_unsupported",
        ));
    }
    reference
        .validate("tmdb")
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))
}

pub(crate) async fn tmdb_images(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
) -> ApiResult<Value> {
    tmdb_reference(integration, reference)?;
    json_response(
        state,
        integration,
        Some(&format!("/3/{}/{}/images", reference.entity, reference.id)),
        None,
        None,
    )
    .await
}

pub(crate) async fn tmdb_image(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
    file: &str,
    backdrop: bool,
) -> ApiResult<(Vec<u8>, ArtworkCredit)> {
    tmdb_reference(integration, reference)?;
    let configuration =
        json_response(state, integration, Some("/3/configuration"), None, None).await?;
    let bytes = download(
        state,
        integration,
        tmdb_url(&configuration, &format!("/{file}"), backdrop)?,
    )
    .await?;
    let attribution = providers::manifests()
        .into_iter()
        .find(|manifest| manifest.provider == "tmdb")
        .map(|manifest| manifest.attribution)
        .ok_or_else(unavailable)?;
    Ok((bytes, tmdb_credit(reference, attribution)))
}

pub(crate) async fn fetch(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
) -> ApiResult<Downloaded> {
    reference
        .validate(&integration.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
    let mut backdrop = None;
    let (url, credit) = match integration.kind.as_str() {
        "tmdb" if matches!(reference.entity.as_str(), "movie" | "tv") => {
            let core = json_response(
                state,
                integration,
                Some(&format!("/3/{}/{}", reference.entity, reference.id)),
                Some(&reference.locale),
                None,
            )
            .await?;
            let patch = providers::decode(
                "tmdb",
                reference,
                core.clone(),
                providers::ContentScope::General,
            )
            .map_err(|_| unavailable())?;
            let poster = core["poster_path"].as_str().ok_or(ApiError(
                StatusCode::NOT_FOUND,
                "provider_artwork_unavailable",
            ))?;
            let configuration =
                json_response(state, integration, Some("/3/configuration"), None, None).await?;
            if let Some(path) = core["backdrop_path"].as_str() {
                backdrop = Some(
                    download(state, integration, tmdb_url(&configuration, path, true)?).await?,
                );
            }
            (
                tmdb_url(&configuration, poster, false)?,
                tmdb_credit(reference, patch.attribution),
            )
        }
        "anilist" if reference.entity == "media" => {
            let value=json_response(state,integration,None,None,Some(json!({"query":"query ($id: Int) { Media(id: $id, type: ANIME, isAdult: false) { id type isAdult title { english romaji native } coverImage { large } } }","variables":{"id":reference.id.parse::<i32>().map_err(|_|unavailable())?}}))).await?;
            let patch = providers::decode(
                "anilist",
                reference,
                value.clone(),
                providers::ContentScope::General,
            )
            .map_err(|_| unavailable())?;
            let url = value["data"]["Media"]["coverImage"]["large"]
                .as_str()
                .ok_or(ApiError(
                    StatusCode::NOT_FOUND,
                    "provider_artwork_unavailable",
                ))?;
            (
                image_url(url)?,
                ArtworkCredit {
                    provider: "anilist".into(),
                    attribution: patch.attribution,
                    source_url: format!("https://anilist.co/anime/{}", reference.id),
                    terms_url: "https://docs.anilist.co/guide/terms-of-use".into(),
                },
            )
        }
        "musicbrainz" if matches!(reference.entity.as_str(), "release" | "release-group") => (
            image_url(&format!(
                "https://coverartarchive.org/{}/{}/front-500",
                reference.entity, reference.id
            ))?,
            ArtworkCredit {
                provider: "coverartarchive".into(),
                attribution: "Cover Art Archive".into(),
                source_url: format!(
                    "https://musicbrainz.org/{}/{}",
                    reference.entity, reference.id
                ),
                terms_url: "https://musicbrainz.org/doc/Cover_Art_Archive".into(),
            },
        ),
        _ => {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "provider_artwork_unsupported",
            ));
        }
    };
    Ok(Downloaded {
        bytes: download(state, integration, url).await?,
        backdrop,
        credit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backdrop_urls_use_the_full_resolution_original() {
        let configuration = json!({"images":{"secure_base_url":"https://image.tmdb.org/t/p/","poster_sizes":["w500"],"backdrop_sizes":["w780","original"]}});
        assert_eq!(
            tmdb_url(&configuration, "/backdrop.jpg", true)
                .unwrap()
                .as_str(),
            "https://image.tmdb.org/t/p/original/backdrop.jpg"
        );
        assert!(tmdb_url(&json!({"images":{"secure_base_url":"https://image.tmdb.org/t/p/","backdrop_sizes":["w300"]}}), "/backdrop.jpg", true).is_err());
        assert!(tmdb_url(&configuration, "/../backdrop.jpg", true).is_err());
    }
    #[test]
    fn artwork_storage_respects_every_cache_control_header_and_field_directive() {
        let mut headers = reqwest::header::HeaderMap::new();
        assert!(storage_permitted(&headers));
        headers.append("cache-control", "public, max-age=3600".parse().unwrap());
        assert!(storage_permitted(&headers));
        headers.append(
            "cache-control",
            "NO-CACHE=\"Content-Type\"".parse().unwrap(),
        );
        assert!(!storage_permitted(&headers));
        headers.remove("cache-control");
        headers.append("cache-control", "private, no-store".parse().unwrap());
        assert!(!storage_permitted(&headers));
    }

    #[tokio::test]
    async fn artwork_http_clients_reject_loopback_and_private_redirect_destinations() {
        for destination in [
            "https://127.0.0.1/poster.jpg",
            "https://[::1]/poster.jpg",
            "https://10.10.0.1/poster.jpg",
        ] {
            let url = image_url(destination).unwrap();
            assert!(integrations::client(url.as_str(), false).await.is_err());
        }
    }
    #[test]
    fn artwork_urls_reject_embedded_credentials_queries_and_insecure_redirects() {
        for value in [
            "http://cdn.example/poster.jpg",
            "https://user:secret@cdn.example/poster.jpg",
            "https://cdn.example/poster.jpg?key=secret",
            "https://cdn.example/poster.jpg#fragment",
            "file:///etc/passwd",
        ] {
            assert!(image_url(value).is_err());
        }
        assert!(image_url("https://cdn.example/poster.jpg").is_ok());
        let configuration = json!({"images":{"secure_base_url":"https://image.tmdb.org/t/p/","poster_sizes":["w500"]}});
        assert_eq!(
            tmdb_url(&configuration, "/poster.jpg", false)
                .unwrap()
                .as_str(),
            "https://image.tmdb.org/t/p/w500/poster.jpg"
        );
        for path in [
            "//host/p.jpg",
            "/../p.jpg",
            "/p.jpg?key=secret",
            "/p.svg",
            "/p%2Fq.jpg",
        ] {
            assert!(tmdb_url(&configuration, path, false).is_err());
        }
    }
}
