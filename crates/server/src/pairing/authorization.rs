use super::{clients::Client, grant::oauth_error, require_account_session, tokens};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;
use uuid::Uuid;

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ClientQuery {
    #[param(max_length = 128)]
    client_id: String,
    #[param(max_length = 2048)]
    redirect_uri: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ClientReview {
    pub client_name: String,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(as = AuthorizationDecision, rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Decision {
    #[schema(max_length = 128)]
    client_id: String,
    #[schema(max_length = 2048)]
    redirect_uri: String,
    #[schema(max_length = 43)]
    code_challenge: String,
    #[schema(max_length = 10)]
    code_challenge_method: String,
    #[schema(max_length = 512)]
    state: String,
    #[serde(default)]
    deny: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DecisionRedirect {
    pub redirect_uri: String,
}

fn invalid_request() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_authorization_request")
}

fn client_for(client_id: &str, redirect_uri: &str) -> ApiResult<Client> {
    let client = Client::native(client_id).map_err(|_| invalid_request())?;
    if client.accepts_redirect(redirect_uri) {
        Ok(client)
    } else {
        Err(invalid_request())
    }
}

fn valid_pkce_value(value: &str) -> bool {
    (43..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~'))
}

fn challenge_of(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

#[utoipa::path(
    get,
    path = "/app-authorizations/review",
    operation_id = "review_app_authorization",
    tag = "pairing",
    summary = "Review an app sign-in",
    description = "Shows which Foxytail app asks to sign in with the caller's account.",
    params(ClientQuery),
    responses((status = 200, description = "OK", body = ClientReview)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn review(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ClientQuery>,
) -> ApiResult<Json<ClientReview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    require_account_session(&identity)?;
    let client = client_for(&input.client_id, &input.redirect_uri)?;
    Ok(Json(ClientReview {
        client_name: client.name().into(),
    }))
}

#[utoipa::path(
    post,
    path = "/app-authorizations/decide",
    operation_id = "decide_app_authorization",
    tag = "pairing",
    summary = "Allow or deny an app sign-in",
    description = "Allows or denies a Foxytail app's sign-in with the caller's account.",
    request_body = Decision,
    responses((status = 200, description = "OK", body = DecisionRedirect)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Decision>,
) -> ApiResult<Json<DecisionRedirect>> {
    let identity = auth::authenticate(&state, &headers).await?;
    require_account_session(&identity)?;
    let client = client_for(&input.client_id, &input.redirect_uri)?;
    if input.code_challenge_method != "S256"
        || !valid_pkce_value(&input.code_challenge)
        || input.code_challenge.len() != 43
        || input.state.is_empty()
        || input.state.len() > 512
    {
        return Err(invalid_request());
    }
    auth::throttle(
        &state,
        &format!("authorization:{}", identity.account_id),
        20,
    )
    .await?;
    let mut redirect = Url::parse(&input.redirect_uri).map_err(|_| invalid_request())?;
    let issuer = state
        .config
        .public_url
        .as_ref()
        .map(|url| url.origin().ascii_serialization())
        .ok_or(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "public_origin_missing",
        ))?;
    if input.deny {
        redirect
            .query_pairs_mut()
            .append_pair("error", "access_denied")
            .append_pair("state", &input.state)
            .append_pair("iss", &issuer);
    } else {
        let code = security::token();
        sqlx::query("INSERT INTO authorization_codes(code_hash,client_id,redirect_uri,code_challenge,account_id,profile_id,expires_at) VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '1 minute')")
            .bind(security::digest(&code))
            .bind(client.id())
            .bind(&input.redirect_uri)
            .bind(&input.code_challenge)
            .bind(identity.account_id)
            .bind(identity.profile_id)
            .execute(&state.db)
            .await?;
        redirect
            .query_pairs_mut()
            .append_pair("code", &code)
            .append_pair("state", &input.state)
            .append_pair("iss", &issuer);
    }
    Ok(Json(DecisionRedirect {
        redirect_uri: redirect.to_string(),
    }))
}

#[derive(sqlx::FromRow)]
struct IssuedCode {
    client_id: String,
    redirect_uri: String,
    code_challenge: String,
    account_id: Uuid,
    profile_id: Uuid,
    live: bool,
}

pub(crate) async fn redeem(
    state: &AppState,
    client: Client,
    code: &str,
    redirect_uri: &str,
    verifier: &str,
) -> ApiResult<tokens::DeviceCredential> {
    if !tokens::valid_token(code) || !valid_pkce_value(verifier) {
        return Err(oauth_error("invalid_grant"));
    }
    auth::throttle(state, "authorization_redeem", 240).await?;
    let mut tx = state.db.begin().await?;
    let issued: IssuedCode = sqlx::query_as("DELETE FROM authorization_codes WHERE code_hash=$1 RETURNING client_id,redirect_uri,code_challenge,account_id,profile_id,expires_at>clock_timestamp() live")
        .bind(security::digest(code))
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| oauth_error("invalid_grant"))?;
    if !issued.live
        || issued.client_id != client.id()
        || issued.redirect_uri != redirect_uri
        || challenge_of(verifier) != issued.code_challenge
    {
        tx.commit().await?;
        return Err(oauth_error("invalid_grant"));
    }
    let (access_token, session) = auth::insert_session(
        &mut tx,
        issued.account_id,
        issued.profile_id,
        client.name(),
        Some(client),
    )
    .await?;
    let credential = tokens::issue(&mut tx, state.server_id, session, access_token, client).await?;
    tx.commit().await?;
    Ok(credential)
}

#[cfg(test)]
mod tests {
    use super::{challenge_of, valid_pkce_value};

    #[test]
    fn pkce_uses_the_s256_transform() {
        assert_eq!(
            challenge_of("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        assert!(!valid_pkce_value("short"));
        assert!(!valid_pkce_value(&"a".repeat(129)));
        assert!(!valid_pkce_value(&format!("{}+", "a".repeat(43))));
    }
}
