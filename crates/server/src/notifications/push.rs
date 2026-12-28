pub mod google;
mod web;

use super::{
    Notification,
    facts::{self, Facts},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use google::{GoogleApp, GoogleSender};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::time::MissedTickBehavior;
use uuid::Uuid;

const DELIVERY_INTERVAL: Duration = Duration::from_secs(5);
const BATCH: i64 = 50;
const CLEANUP_ROUNDS: u32 = 720;
const ENDPOINT_LIMIT: usize = 4096;
const INSTALLATION_LIMIT: usize = 200;

enum Delivery {
    Sent,
    Gone,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PushOptions {
    pub web_key: String,
    pub google: Option<GoogleApp>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PushSubscriptionInput {
    #[schema(schema_with = crate::api::closed_variants::<PushSubscription>)]
    pub subscription: PushSubscription,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "service", rename_all = "snake_case", deny_unknown_fields)]
pub enum PushSubscription {
    Web {
        #[schema(max_length = 4096)]
        endpoint: String,
        #[schema(max_length = 100)]
        p256dh: String,
        #[schema(max_length = 40)]
        auth: String,
    },
    Google {
        #[schema(max_length = 200)]
        installation: String,
    },
}

struct Address {
    service: &'static str,
    value: String,
    public_key: Option<Vec<u8>>,
    auth_secret: Option<Vec<u8>>,
}

impl PushSubscription {
    fn address(&self) -> Option<Address> {
        match self {
            Self::Web {
                endpoint,
                p256dh,
                auth,
            } => {
                let url = url::Url::parse(endpoint).ok()?;
                let public_key = URL_SAFE_NO_PAD.decode(p256dh.trim_end_matches('=')).ok()?;
                let auth_secret = URL_SAFE_NO_PAD.decode(auth.trim_end_matches('=')).ok()?;
                (url.scheme() == "https"
                    && endpoint.len() <= ENDPOINT_LIMIT
                    && public_key.len() == web::PUBLIC_KEY_LENGTH
                    && auth_secret.len() == web::AUTH_SECRET_LENGTH)
                    .then_some(Address {
                        service: "web",
                        value: endpoint.clone(),
                        public_key: Some(public_key),
                        auth_secret: Some(auth_secret),
                    })
            }
            Self::Google { installation } => ((1..=INSTALLATION_LIMIT)
                .contains(&installation.len())
                && installation.bytes().all(|byte| byte.is_ascii_graphic()))
            .then_some(Address {
                service: "google",
                value: installation.clone(),
                public_key: None,
                auth_secret: None,
            }),
        }
    }
}

#[utoipa::path(
    get,
    path = "/push-options",
    operation_id = "get_push_options",
    tag = "notifications",
    summary = "Get push options",
    description = "Returns what a browser or phone needs to register for push notifications.",
    responses((status = 200, description = "OK", body = PushOptions)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "account", "reason": "Called by the device that registers itself"})))
)]
pub async fn options(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<PushOptions>> {
    auth::authenticate(&state, &headers).await?;
    Ok(Json(PushOptions {
        web_key: URL_SAFE_NO_PAD.encode(web::server_key(&state).await?.public()),
        google: google::app(&state).await?,
    }))
}

#[utoipa::path(
    put,
    path = "/push-subscriptions/current",
    operation_id = "register_push_subscription",
    tag = "notifications",
    summary = "Register for push notifications",
    description = "Registers the calling browser or phone for push notifications.",
    request_body = PushSubscriptionInput,
    responses((status = 200, description = "OK", body = PushSubscriptionInput)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "account", "reason": "Called by the device that registers itself"})))
)]
pub async fn subscribe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PushSubscriptionInput>,
) -> ApiResult<Json<PushSubscriptionInput>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    auth::throttle(
        &state,
        &format!("push_subscription:{}", identity.session_id),
        30,
    )
    .await?;
    let address = input.subscription.address().ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "invalid_push_subscription",
    ))?;
    let mut tx = state.db.begin().await?;
    sqlx::query(
        "DELETE FROM push_subscriptions WHERE service=$1 AND address=$2 AND session_id<>$3",
    )
    .bind(address.service)
    .bind(&address.value)
    .bind(identity.session_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO push_subscriptions(session_id,service,address,public_key,auth_secret) VALUES($1,$2,$3,$4,$5) ON CONFLICT(session_id) DO UPDATE SET service=excluded.service,address=excluded.address,public_key=excluded.public_key,auth_secret=excluded.auth_secret,created_at=now()")
        .bind(identity.session_id)
        .bind(address.service)
        .bind(&address.value)
        .bind(&address.public_key)
        .bind(&address.auth_secret)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(input))
}

#[utoipa::path(
    delete,
    path = "/push-subscriptions/current",
    operation_id = "delete_push_subscription",
    tag = "notifications",
    summary = "Stop push notifications",
    description = "Stops push notifications for the calling browser or phone.",
    responses((status = 204, description = "No content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "account", "reason": "Called by the device that registers itself"})))
)]
pub async fn unsubscribe(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    sqlx::query("DELETE FROM push_subscriptions WHERE session_id=$1")
        .bind(identity.session_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
struct Subscription {
    session_id: Uuid,
    service: String,
    address: String,
    public_key: Option<Vec<u8>>,
    auth_secret: Option<Vec<u8>>,
}

#[derive(sqlx::FromRow)]
struct Pending {
    profile_id: Uuid,
    #[sqlx(flatten)]
    facts: Facts,
}

pub(crate) async fn run(state: &AppState) -> anyhow::Result<()> {
    let mut google = GoogleSender::default();
    let mut timer = tokio::time::interval(DELIVERY_INTERVAL);
    timer.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut rounds = 0_u32;
    loop {
        timer.tick().await;
        if rounds.is_multiple_of(CLEANUP_ROUNDS) {
            sqlx::query("DELETE FROM notifications WHERE created_at<now()-interval '90 days'")
                .execute(&state.db)
                .await?;
        }
        rounds = rounds.wrapping_add(1);
        if let Err(ApiError(_, code)) = deliver_pending(state, &mut google).await {
            tracing::warn!(error_code = code, "Push notifications deferred");
        }
    }
}

async fn deliver_pending(state: &AppState, google: &mut GoogleSender) -> ApiResult<()> {
    let sql = format!(
        "WITH pending AS (UPDATE notifications SET pushed=true WHERE id IN (SELECT id FROM notifications WHERE NOT pushed ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING id) {} WHERE n.id IN (SELECT id FROM pending) AND NOT n.protected AND n.read_at IS NULL AND n.created_at>now()-interval '1 hour' ORDER BY n.created_at",
        facts::SELECT.replacen("SELECT ", "SELECT n.profile_id,", 1)
    );
    let pending: Vec<Pending> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(BATCH)
        .fetch_all(&state.db)
        .await?;
    for Pending { profile_id, facts } in pending {
        deliver(state, google, profile_id, &facts.into()).await?;
    }
    Ok(())
}

async fn deliver(
    state: &AppState,
    google: &mut GoogleSender,
    profile: Uuid,
    notification: &Notification,
) -> ApiResult<()> {
    let subscriptions: Vec<Subscription> = sqlx::query_as("SELECT p.session_id,p.service,p.address,p.public_key,p.auth_secret FROM push_subscriptions p JOIN sessions s ON s.id=p.session_id WHERE s.profile_id=$1 ORDER BY p.created_at,p.session_id")
        .bind(profile)
        .fetch_all(&state.db)
        .await?;
    for subscription in subscriptions {
        let mut connection = state.db.acquire().await?;
        let identity = match auth::background_session_identity(
            &mut connection,
            subscription.session_id,
            profile,
        )
        .await
        {
            Ok(identity) => identity,
            Err(ApiError(StatusCode::UNAUTHORIZED, _)) => continue,
            Err(error) => return Err(error),
        };
        drop(connection);
        if notification.kind == super::NotificationKind::Approval && !identity.admin {
            continue;
        }
        let delivery = match subscription.service.as_str() {
            "web" => web::send(state, &subscription, notification).await,
            _ => google.send(state, &subscription.address).await,
        };
        match delivery {
            Ok(Delivery::Sent) => {}
            Ok(Delivery::Gone) => {
                sqlx::query("DELETE FROM push_subscriptions WHERE session_id=$1 AND address=$2")
                    .bind(subscription.session_id)
                    .bind(&subscription.address)
                    .execute(&state.db)
                    .await?;
            }
            Err(error) => {
                tracing::warn!(error_code = "push_failed", service = subscription.service, cause = %error, "Push notification not delivered");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn web(endpoint: &str, key_length: usize) -> PushSubscription {
        PushSubscription::Web {
            endpoint: endpoint.into(),
            p256dh: URL_SAFE_NO_PAD.encode(vec![4; key_length]),
            auth: URL_SAFE_NO_PAD.encode([7; web::AUTH_SECRET_LENGTH]),
        }
    }

    #[test]
    fn subscriptions_need_a_secure_address_and_complete_keys() {
        let endpoint = "https://push.example.org/send/abc";
        assert!(web(endpoint, web::PUBLIC_KEY_LENGTH).address().is_some());
        assert!(web(endpoint, 10).address().is_none());
        assert!(
            web("http://push.example.org/send/abc", web::PUBLIC_KEY_LENGTH)
                .address()
                .is_none()
        );
        let google = |installation: &str| {
            PushSubscription::Google {
                installation: installation.into(),
            }
            .address()
        };
        assert!(google("cAbC_DEF-1").is_some());
        assert!(google("").is_none());
        assert!(google("a b").is_none());
    }
}
