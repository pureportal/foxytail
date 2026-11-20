use axum::{
    extract::Request,
    http::{Extensions, HeaderMap, HeaderValue, StatusCode, Version, header},
    middleware::Next,
    response::Response,
};
use tower_http::compression::{
    CompressionLayer,
    predicate::{Predicate, SizeAbove},
};

const COMPRESSED_API: &[&str] = &[
    "/api/v1/items",
    "/api/v1/movies",
    "/api/v1/television",
    "/api/v1/music",
    "/api/v1/books",
    "/api/v1/discover",
    "/api/v1/collections",
    "/api/v1/franchises",
    "/api/v1/youtube",
    "/api/v1/continue-watching",
    "/api/v1/watchlist",
    "/api/v1/wanted",
    "/api/v1/recommendations",
    "/api/v1/requests",
    "/api/v1/libraries",
    "/api/v1/openapi.json",
];

const COMPRESSED_TYPES: &[&str] = &[
    "application/json",
    "text/html",
    "text/css",
    "text/javascript",
    "application/javascript",
    "image/svg+xml",
    "application/manifest+json",
];

#[derive(Clone, Copy)]
struct Compressible;

pub(crate) async fn compression_scope(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let compressible =
        !path.starts_with("/api/") || COMPRESSED_API.iter().any(|prefix| path.starts_with(prefix));
    let mut response = next.run(request).await;
    if compressible {
        response.extensions_mut().insert(Compressible);
    }
    response
}

fn compressible(
    status: StatusCode,
    _: Version,
    headers: &HeaderMap,
    extensions: &Extensions,
) -> bool {
    extensions.get::<Compressible>().is_some()
        && status != StatusCode::PARTIAL_CONTENT
        && headers
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next())
            .is_some_and(|kind| COMPRESSED_TYPES.contains(&kind.trim()))
}

pub(crate) fn compression() -> CompressionLayer<impl Predicate> {
    CompressionLayer::new().compress_when(
        (compressible as fn(StatusCode, Version, &HeaderMap, &Extensions) -> bool)
            .and(SizeAbove::new(1024)),
    )
}

pub(crate) async fn cache_policy(request: Request, next: Next) -> Response {
    let fingerprinted = request.uri().path().starts_with("/assets/");
    let mut response = next.run(request).await;
    let policy = if fingerprinted && response.status().is_success() {
        "public, max-age=31536000, immutable"
    } else {
        "private, no-store"
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(policy));
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_marked_text_responses_are_compressed() {
        let mut json = HeaderMap::new();
        json.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=utf-8"),
        );
        let mut video = HeaderMap::new();
        video.insert(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
        let mut marked = Extensions::new();
        marked.insert(Compressible);
        let unmarked = Extensions::new();
        assert!(compressible(
            StatusCode::OK,
            Version::HTTP_11,
            &json,
            &marked
        ));
        assert!(!compressible(
            StatusCode::OK,
            Version::HTTP_11,
            &json,
            &unmarked
        ));
        assert!(!compressible(
            StatusCode::OK,
            Version::HTTP_11,
            &video,
            &marked
        ));
        assert!(!compressible(
            StatusCode::PARTIAL_CONTENT,
            Version::HTTP_11,
            &json,
            &marked
        ));
    }
}
