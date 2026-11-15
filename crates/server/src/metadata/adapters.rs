mod anilist;
mod mdblist;
mod musicbrainz;
mod omdb;
mod openlibrary;
mod tmdb;

#[cfg(test)]
mod tests;

pub(crate) use tmdb::authenticate as authenticate_tmdb;

use super::providers::Reference;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::Integration,
    security,
};
use axum::http::StatusCode;
use reqwest::{Client, RequestBuilder};
use serde_json::Value;
use url::Url;

pub(crate) struct RequestContext<'a> {
    pub client: &'a Client,
    pub url: Url,
    pub credential: &'a str,
    pub options: &'a Value,
}

pub(crate) struct SearchQuery<'a> {
    pub entity: &'a str,
    pub query: &'a str,
    pub locale: &'a str,
    pub page: u32,
}

pub(crate) trait Provider: Sync {
    fn requires_credential(&self) -> bool {
        false
    }

    fn fetch(
        &self,
        context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder>;

    fn search(
        &self,
        context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder>;

    fn health(&self, context: RequestContext<'_>) -> ApiResult<RequestBuilder>;

    fn healthy_response(&self, value: &Value) -> bool;
}

static PROVIDERS: [(&str, &dyn Provider); 6] = [
    ("omdb", &omdb::Omdb),
    ("mdblist", &mdblist::MdbList),
    ("tmdb", &tmdb::Tmdb),
    ("musicbrainz", &musicbrainz::MusicBrainz),
    ("anilist", &anilist::AniList),
    ("openlibrary", &openlibrary::OpenLibrary),
];

pub(crate) fn resolve(kind: &str) -> Option<&'static dyn Provider> {
    PROVIDERS
        .iter()
        .find_map(|(name, provider)| (*name == kind).then_some(*provider))
}

pub(crate) fn credential(
    state: &AppState,
    integration: &Integration,
    provider: &dyn Provider,
) -> ApiResult<String> {
    if !provider.requires_credential() {
        return Ok(String::new());
    }
    security::decrypt(&integration.encrypted_secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))
}
