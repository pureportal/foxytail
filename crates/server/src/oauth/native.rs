use crate::{
    AppState,
    pairing::{clients::Client, grant},
};
use axum::{
    Json,
    body::Body,
    extract::{Form, FromRequest, State},
    http::{HeaderMap, Method, Request, StatusCode},
    response::{IntoResponse, Response},
};
use pureportal_api::{api::BoxFuture, oauth::NativeGrants};
use serde::de::DeserializeOwned;

pub(crate) struct NativeClients(pub(crate) AppState);

async fn form<T: DeserializeOwned>(headers: &HeaderMap, body: &[u8]) -> Option<T> {
    let mut request = Request::builder()
        .method(Method::POST)
        .body(Body::from(body.to_vec()))
        .ok()?;
    *request.headers_mut() = headers.clone();
    Form::<T>::from_request(request, &())
        .await
        .ok()
        .map(|Form(value)| value)
}

fn invalid_request() -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(serde_json::json!({ "error": "invalid_request" })),
    )
        .into_response()
}

impl NativeGrants for NativeClients {
    fn owns(&self, client_id: &str) -> bool {
        Client::parse(client_id).is_ok()
    }

    fn token<'a>(&'a self, headers: &'a HeaderMap, body: &'a [u8]) -> BoxFuture<'a, Response> {
        Box::pin(async move {
            match form(headers, body).await {
                Some(input) => grant::token(State(self.0.clone()), Form(input))
                    .await
                    .into_response(),
                None => invalid_request(),
            }
        })
    }

    fn revoke<'a>(&'a self, headers: &'a HeaderMap, body: &'a [u8]) -> BoxFuture<'a, Response> {
        Box::pin(async move {
            match form(headers, body).await {
                Some(input) => grant::revoke(State(self.0.clone()), Form(input))
                    .await
                    .into_response(),
                None => invalid_request(),
            }
        })
    }
}
