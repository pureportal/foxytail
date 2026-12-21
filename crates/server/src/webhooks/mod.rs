mod store;

use crate::AppState;
use axum::Router;
use pureportal_api::webhooks::{
    Audience, DeliveryWorker, EventDefinition, EventSubject, GuardedSender, Publication,
    WebhookPublisher, WebhookRouterOptions, WorkerOptions, define_events, webhook_routes,
};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

pub(crate) use pureportal_api::webhooks::{webhook_openapi, webhooks_document};

pub(crate) const REQUEST_CREATED: &str = "foxytail.request.created";
pub(crate) const REQUEST_COMPLETED: &str = "foxytail.request.completed";
pub(crate) const MEDIA_ADDED: &str = "foxytail.media.added";

const BATCH: i64 = 50;

fn request_data(extra: &[&str]) -> Value {
    let mut properties = json!({
        "requestId": { "type": "string", "format": "uuid" },
        "title": { "type": "string" },
        "kind": { "type": "string" }
    });
    for name in extra {
        properties[*name] = json!({ "type": "string" });
    }
    let mut required = vec!["requestId", "title", "kind"];
    required.extend_from_slice(extra);
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": properties,
        "required": required
    })
}

pub(crate) fn events() -> Vec<EventDefinition> {
    define_events(
        "foxytail",
        vec![
            EventDefinition {
                event_type: REQUEST_CREATED.to_owned(),
                description: "Someone asked for a title. `status` is `awaiting_approval` when an administrator has to approve it first.".to_owned(),
                data: request_data(&["status"]),
            },
            EventDefinition {
                event_type: REQUEST_COMPLETED.to_owned(),
                description: "A requested title is in the library and can be played.".to_owned(),
                data: request_data(&[]),
            },
            EventDefinition {
                event_type: MEDIA_ADDED.to_owned(),
                description: "A download for a request was imported into the library.".to_owned(),
                data: request_data(&[]),
            },
        ],
    )
    .expect("Foxytail events follow the naming rules")
}

pub(crate) fn routes(state: &AppState) -> Router {
    webhook_routes(WebhookRouterOptions {
        store: Arc::new(store::PgWebhookStore::new(state.db.clone())),
        events: events(),
        allow_http_urls: state.config.local_http,
    })
}

pub(crate) async fn queue(
    connection: &mut PgConnection,
    event_type: &str,
    request: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO webhook_outbox(event_type,request_id) VALUES($1,$2)")
        .bind(event_type)
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

#[derive(FromRow)]
struct Queued {
    id: i64,
    event_type: String,
    request_id: Uuid,
}

#[derive(FromRow)]
struct RequestFacts {
    title: String,
    kind: String,
    status: String,
    recipients: Vec<Uuid>,
}

fn publication(origin: &str, queued: &Queued, facts: RequestFacts) -> Publication {
    let mut data = json!({
        "requestId": queued.request_id,
        "title": facts.title,
        "kind": facts.kind
    });
    if queued.event_type == REQUEST_CREATED {
        data["status"] = json!(facts.status);
    }
    Publication {
        event_type: queued.event_type.clone(),
        subject: EventSubject {
            uri: format!("foxytail://request/{}", queued.request_id),
            web_url: format!("{origin}/requests/{}", queued.request_id),
            title: facts.title,
        },
        data,
        tenant: None,
        audience: Audience::Users(facts.recipients.iter().map(Uuid::to_string).collect()),
    }
}

async fn publish(state: &AppState, publisher: &WebhookPublisher) -> anyhow::Result<()> {
    let mut tx = state.db.begin().await?;
    let queued: Vec<Queued> = sqlx::query_as(
        "SELECT id,event_type,request_id FROM webhook_outbox ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED",
    )
    .bind(BATCH)
    .fetch_all(&mut *tx)
    .await?;
    let origin = state.config.origin();
    for event in &queued {
        let facts: Option<RequestFacts> = sqlx::query_as("SELECT r.title,r.kind,r.status,ARRAY(SELECT DISTINCT a.id FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE p.id IN (SELECT i.profile_id FROM request_interests i WHERE i.request_id=r.id) OR (a.admin AND NOT r.protected)) recipients FROM requests r WHERE r.id=$1")
            .bind(event.request_id)
            .fetch_optional(&mut *tx)
            .await?;
        if let Some(facts) = facts {
            publisher
                .publish(publication(&origin, event, facts))
                .await?;
        }
        sqlx::query("DELETE FROM webhook_outbox WHERE id=$1")
            .bind(event.id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn run(state: &AppState) -> anyhow::Result<()> {
    let store = Arc::new(store::PgWebhookStore::new(state.db.clone()));
    let publisher = WebhookPublisher::new(store.clone(), &events()).map_err(anyhow::Error::msg)?;
    let worker = Arc::new(
        DeliveryWorker::new(WorkerOptions {
            store,
            slug: "foxytail".to_owned(),
            on_disabled: Arc::new(|disabled| {
                Box::pin(async move {
                    tracing::warn!(
                        error_code = "webhook_disabled",
                        subscription = %disabled.subscription_id,
                        "Webhook subscription disabled after repeated failures"
                    );
                })
            }),
            sender: Arc::new(GuardedSender {
                allow_http: state.config.local_http,
                allow_private_addresses: state.config.local_http,
            }),
        })
        .map_err(anyhow::Error::msg)?,
    );
    let mut timer = tokio::time::interval(Duration::from_secs(5));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut rounds = 0_u32;
    loop {
        timer.tick().await;
        if let Err(error) = publish(state, &publisher).await {
            tracing::warn!(error_code = "webhook_publish_failed", cause = %error, "Webhook events deferred");
        }
        if let Err(error) = worker.run_once(BATCH as usize).await {
            tracing::warn!(error_code = "webhook_delivery_failed", cause = %error, "Webhook deliveries deferred");
        }
        rounds = rounds.wrapping_add(1);
        if rounds.is_multiple_of(720)
            && let Err(error) = worker.prune().await
        {
            tracing::warn!(error_code = "webhook_prune_failed", cause = %error, "Webhook delivery pruning deferred");
        }
    }
}
