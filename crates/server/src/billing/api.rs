use super::{app, licence_file};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_billing::{
    IntentStatus, LicenceClient, LicenceState,
    catalog::{Channel, Interval, OfferKind},
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

#[derive(Clone, Copy, Default, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PurchaseChannel {
    #[default]
    Web,
    Msstore,
}

impl PurchaseChannel {
    fn channel(self) -> Channel {
        match self {
            PurchaseChannel::Web => Channel::Web,
            PurchaseChannel::Msstore => Channel::Msstore,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize, ToSchema)]
pub enum OfferChannel {
    #[default]
    #[serde(rename = "web")]
    Web,
    #[serde(rename = "msstore")]
    Msstore,
    #[serde(rename = "google-play")]
    GooglePlay,
}

impl OfferChannel {
    fn channel(self) -> Channel {
        match self {
            OfferChannel::Web => Channel::Web,
            OfferChannel::Msstore => Channel::Msstore,
            OfferChannel::GooglePlay => Channel::GooglePlay,
        }
    }
}

#[derive(Deserialize, IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct PlanQuery {
    #[serde(default)]
    #[param(inline)]
    channel: OfferChannel,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlanOffer {
    pub offer_id: String,
    pub plan: String,
    pub kind: String,
    pub interval: Option<String>,
    pub amount_minor: i64,
    pub currency: String,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Plan {
    pub plan: String,
    pub entitlements: Vec<String>,
    pub valid_until: Option<DateTime<Utc>>,
    pub subscription: bool,
    pub linked: bool,
    pub account_url: String,
    pub offers: Vec<PlanOffer>,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CheckoutInput {
    #[schema(max_length = 200)]
    offer_id: String,
    #[serde(default)]
    channel: PurchaseChannel,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Checkout {
    id: String,
    url: String,
    status: String,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CheckoutProgress {
    status: String,
    plan: Plan,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RestoreLink {
    url: String,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlayPurchaseInput {
    #[schema(max_length = 200)]
    offer_id: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlayPurchaseIds {
    obfuscated_account_id: String,
    obfuscated_profile_id: String,
    binding: String,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct LicenceFileInput {
    #[schema(max_length = 65536)]
    licence: String,
}

pub fn plan(licence: &LicenceClient, current: LicenceState, channel: Channel) -> Plan {
    let offers = app()
        .offers(channel)
        .iter()
        .map(|offer| PlanOffer {
            offer_id: offer.offer_id.clone(),
            plan: offer.plan.as_str().to_owned(),
            kind: match offer.kind {
                OfferKind::Subscription => "subscription",
                OfferKind::OneTime => "one_time",
            }
            .to_owned(),
            interval: offer.interval.map(|interval| {
                match interval {
                    Interval::Month => "month",
                    Interval::Year => "year",
                }
                .to_owned()
            }),
            amount_minor: offer.price.amount_minor,
            currency: offer.price.currency.clone(),
        })
        .collect();
    Plan {
        plan: current.snapshot.plan.as_str().to_owned(),
        entitlements: current.snapshot.entitlements,
        valid_until: current
            .snapshot
            .valid_until
            .and_then(|seconds| DateTime::from_timestamp(seconds, 0)),
        subscription: current
            .claims
            .is_some_and(|claims| claims.paid_through.is_some()),
        linked: current.holder_id.is_some(),
        account_url: licence.hub().url().to_owned(),
        offers,
    }
}

fn return_url(state: &AppState, headers: &HeaderMap) -> ApiResult<String> {
    state
        .config
        .public_origin(headers)
        .and_then(|origin| origin.join("settings/plan").ok())
        .map(String::from)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_host"))
}

fn intent_status(status: IntentStatus) -> String {
    match status {
        IntentStatus::Open => "open",
        IntentStatus::Checkout => "checkout",
        IntentStatus::Completed => "completed",
        IntentStatus::Expired => "expired",
        IntentStatus::Refused => "refused",
        IntentStatus::Refunded => "refunded",
    }
    .to_owned()
}

#[utoipa::path(
    get,
    path = "/plans/current",
    operation_id = "get_plan",
    tag = "plan",
    summary = "Get the server's plan",
    description = "Shows the server's Foxytail plan, its features and when it renews.",
    params(PlanQuery),
    responses((status = 200, description = "OK", body = Plan)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["subscription", "licence", "plus"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PlanQuery>,
) -> ApiResult<Json<Plan>> {
    auth::authenticate(&state, &headers).await?;
    let current = state.licence.current()?;
    Ok(Json(plan(&state.licence, current, query.channel.channel())))
}

#[utoipa::path(
    post,
    path = "/plans/refresh",
    operation_id = "refresh_plan",
    tag = "plan",
    summary = "Refresh the server's plan",
    description = "Checks the PurePortal account for plan changes now instead of waiting for the next check.",
    params(PlanQuery),
    responses((status = 200, description = "OK", body = Plan)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "openWorld": true})))
)]
pub async fn refresh(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PlanQuery>,
) -> ApiResult<Json<Plan>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let current = super::refresh(&state.licence).await?;
    Ok(Json(plan(&state.licence, current, query.channel.channel())))
}

#[utoipa::path(
    post,
    path = "/plan-checkouts",
    operation_id = "create_plan_checkout",
    tag = "plan",
    summary = "Start buying a plan",
    description = "Starts a checkout for a Foxytail plan and returns the payment page.",
    request_body = CheckoutInput,
    responses((status = 201, description = "Created", body = Checkout)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Purchases happen in the app"})))
)]
pub async fn checkout(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CheckoutInput>,
) -> ApiResult<axum::response::Response> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let channel = input.channel.channel();
    if app().offer(channel, &input.offer_id).is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "unknown_offer"));
    }
    let return_url = return_url(&state, &headers)?;
    let intent = state
        .licence
        .with_credential(async |hub, stored| {
            hub.create_checkout_intent(&stored.credential, &input.offer_id, channel, &return_url)
                .await
        })
        .await?;
    Ok(crate::api::created(
        format!("/api/v1/plan-checkouts/{}", intent.id),
        Checkout {
            id: intent.id,
            url: intent.url,
            status: intent_status(intent.status),
        },
    ))
}

#[utoipa::path(
    get,
    path = "/plan-checkouts/{id}",
    operation_id = "get_plan_checkout",
    tag = "plan",
    summary = "Get a plan checkout",
    description = "Shows whether a plan checkout is paid.",
    params(("id" = String, Path, max_length = 100), PlanQuery),
    responses((status = 200, description = "OK", body = CheckoutProgress)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Purchases happen in the app"})))
)]
pub async fn checkout_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<PlanQuery>,
) -> ApiResult<Json<CheckoutProgress>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let intent = state
        .licence
        .with_credential(async |hub, stored| hub.checkout_intent(&stored.credential, &id).await)
        .await?;
    let current = if intent.status == IntentStatus::Completed {
        state.licence.refresh().await?
    } else {
        state.licence.current()?
    };
    Ok(Json(CheckoutProgress {
        status: intent_status(intent.status),
        plan: plan(&state.licence, current, query.channel.channel()),
    }))
}

#[utoipa::path(
    post,
    path = "/plans/restore",
    operation_id = "restore_plan",
    tag = "plan",
    summary = "Restore a purchased plan",
    description = "Returns a link that restores a plan bought on another server.",
    responses((status = 200, description = "OK", body = RestoreLink)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Purchases happen in the app"})))
)]
pub async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<RestoreLink>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let return_url = return_url(&state, &headers)?;
    let link = state.licence.restore(Some(&return_url)).await?;
    Ok(Json(RestoreLink { url: link.url }))
}

#[utoipa::path(
    post,
    path = "/play-purchases",
    operation_id = "create_play_purchase",
    tag = "plan",
    summary = "Prepare a Google Play purchase",
    description = "Returns the identifiers a Google Play purchase of a plan needs.",
    request_body = PlayPurchaseInput,
    responses((status = 200, description = "OK", body = PlayPurchaseIds)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Purchases happen in the app"})))
)]
pub async fn play_purchase_ids(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PlayPurchaseInput>,
) -> ApiResult<Json<PlayPurchaseIds>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    if let Some(offer) = &input.offer_id
        && app().offer(Channel::GooglePlay, offer).is_none()
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "unknown_offer"));
    }
    let ids = state
        .licence
        .with_credential(async |hub, stored| {
            hub.google_play_purchase_ids(&stored.credential, input.offer_id.as_deref())
                .await
        })
        .await?;
    Ok(Json(PlayPurchaseIds {
        obfuscated_account_id: ids.obfuscated_account_id,
        obfuscated_profile_id: ids.obfuscated_profile_id,
        binding: ids.binding,
    }))
}

#[utoipa::path(
    post,
    path = "/licences/import",
    operation_id = "import_licence",
    tag = "plan",
    summary = "Import a licence file",
    description = "Activates a plan from a licence file for servers without internet access.",
    params(PlanQuery),
    request_body = LicenceFileInput,
    responses((status = 200, description = "OK", body = Plan)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Licence files come from the user's account download"})))
)]
pub async fn import_licence(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PlanQuery>,
    Json(input): Json<LicenceFileInput>,
) -> ApiResult<Json<Plan>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let current = licence_file::import(
        &state.licence,
        &state.config.licence_directory(),
        &input.licence,
    )?;
    Ok(Json(plan(&state.licence, current, query.channel.channel())))
}
