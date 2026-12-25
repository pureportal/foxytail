mod agents;
pub(crate) mod apps;
mod consent;
mod native;
mod store;
pub(crate) mod tokens;
pub(crate) mod trust;

use crate::{config::Config, remote::network};
use axum::{extract::Request, middleware::Next, response::Response};
use pureportal_api::{
    api::ClientAddress,
    oauth::{
        AuthorizationServer, AuthorizationServerOptions, GuardedClientDocumentFetcher, NativeGrants,
    },
};
use pureportal_auth::ClientInfo;
use sqlx::PgPool;
use std::sync::Arc;

pub(crate) use agents::{bridge, revoke_agent_sessions};
pub(crate) use apps::ConnectedApps;
pub(crate) use consent::routes;
pub(crate) use native::NativeClients;

pub(crate) type Authorization = AuthorizationServer<store::PgOAuthStore>;

pub(crate) const TOKEN_PREFIX: &str = "foxytail";

pub(crate) async fn client_address(mut request: Request, next: Next) -> Response {
    let ip = network::client_address(request.headers(), request.extensions());
    request
        .extensions_mut()
        .insert(ClientInfo { ip, country: None });
    request.extensions_mut().insert(ClientAddress(
        ip.map(|address| address.to_string()).unwrap_or_default(),
    ));
    next.run(request).await
}

pub(crate) fn server(
    config: &Config,
    db: PgPool,
    native_grants: Option<Arc<dyn NativeGrants>>,
) -> anyhow::Result<Arc<Authorization>> {
    Ok(Arc::new(AuthorizationServer::new(
        AuthorizationServerOptions {
            issuer: config.origin(),
            resource_name: crate::api::TITLE.to_owned(),
            token_prefix: TOKEN_PREFIX.to_owned(),
            secret: crate::security::digest(&format!("oauth:{}", hex::encode(config.master_key))),
            store: store::PgOAuthStore::new(db),
            fetcher: Arc::new(GuardedClientDocumentFetcher),
            first_party_clients: Vec::new(),
            native_grants,
        },
    )?))
}
