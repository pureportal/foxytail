use pureportal_api::{
    api::BoxFuture,
    webhooks::{
        Audience, DeliveryCursor, DeliveryStatus, DisabledSubscription, DueDelivery, FailedAttempt,
        NewSubscription, Owner, WebhookDelivery, WebhookStore, WebhookStoreResult,
        WebhookSubscription,
    },
};
use sqlx::{FromRow, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

const SUBSCRIPTION_COLUMNS: &str = "id::text AS id,url,event_types,created_at,disabled_at";
const DELIVERY_COLUMNS: &str = "id,subscription_id::text AS subscription_id,event_type,status,attempts,created_at,last_attempt_at,last_status,last_error";

pub(crate) struct PgWebhookStore {
    db: PgPool,
}

impl PgWebhookStore {
    pub(crate) fn new(db: PgPool) -> Self {
        Self { db }
    }
}

fn account(owner: &Owner) -> WebhookStoreResult<Uuid> {
    Ok(Uuid::parse_str(&owner.user_id)?)
}

fn message_id() -> String {
    format!("msg_{}", Uuid::new_v4().simple())
}

#[derive(FromRow)]
struct SubscriptionRow {
    id: String,
    url: String,
    event_types: Vec<String>,
    created_at: OffsetDateTime,
    disabled_at: Option<OffsetDateTime>,
}

impl From<SubscriptionRow> for WebhookSubscription {
    fn from(row: SubscriptionRow) -> Self {
        WebhookSubscription {
            id: row.id,
            url: row.url,
            event_types: row.event_types,
            created_at: row.created_at,
            disabled_at: row.disabled_at,
        }
    }
}

#[derive(FromRow)]
struct DeliveryRow {
    id: String,
    subscription_id: String,
    event_type: String,
    status: String,
    attempts: i32,
    created_at: OffsetDateTime,
    last_attempt_at: Option<OffsetDateTime>,
    last_status: Option<i32>,
    last_error: Option<String>,
}

impl TryFrom<DeliveryRow> for WebhookDelivery {
    type Error = pureportal_api::webhooks::WebhookStoreError;

    fn try_from(row: DeliveryRow) -> Result<Self, Self::Error> {
        Ok(WebhookDelivery {
            status: DeliveryStatus::parse(&row.status)
                .ok_or_else(|| format!("Unknown delivery status {:?}", row.status))?,
            attempts: u32::try_from(row.attempts)?,
            last_status: row.last_status.map(u16::try_from).transpose()?,
            id: row.id,
            subscription_id: row.subscription_id,
            event_type: row.event_type,
            created_at: row.created_at,
            last_attempt_at: row.last_attempt_at,
            last_error: row.last_error,
        })
    }
}

#[derive(FromRow)]
struct DueRow {
    id: String,
    subscription_id: String,
    url: String,
    secret: String,
    payload: String,
    attempts: i32,
    created_at: OffsetDateTime,
}

#[derive(FromRow)]
struct DisabledRow {
    user_id: Uuid,
    url: String,
    disabled_at: Option<OffsetDateTime>,
}

impl WebhookStore for PgWebhookStore {
    fn create_subscription(
        &self,
        input: NewSubscription,
    ) -> BoxFuture<'_, WebhookStoreResult<WebhookSubscription>> {
        Box::pin(async move {
            let row: SubscriptionRow = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "INSERT INTO webhook_subscriptions(id,user_id,url,event_types,secret,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING {SUBSCRIPTION_COLUMNS}"
            )))
            .bind(Uuid::new_v4())
            .bind(account(&input.owner)?)
            .bind(&input.url)
            .bind(&input.event_types)
            .bind(&input.secret)
            .bind(input.at)
            .fetch_one(&self.db)
            .await?;
            Ok(row.into())
        })
    }

    fn count_subscriptions<'a>(
        &'a self,
        owner: &'a Owner,
    ) -> BoxFuture<'a, WebhookStoreResult<usize>> {
        Box::pin(async move {
            let count: i64 =
                sqlx::query_scalar("SELECT count(*) FROM webhook_subscriptions WHERE user_id=$1")
                    .bind(account(owner)?)
                    .fetch_one(&self.db)
                    .await?;
            Ok(usize::try_from(count)?)
        })
    }

    fn list_subscriptions<'a>(
        &'a self,
        owner: &'a Owner,
    ) -> BoxFuture<'a, WebhookStoreResult<Vec<WebhookSubscription>>> {
        Box::pin(async move {
            let rows: Vec<SubscriptionRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT {SUBSCRIPTION_COLUMNS} FROM webhook_subscriptions WHERE user_id=$1 ORDER BY id::text"
            )))
            .bind(account(owner)?)
            .fetch_all(&self.db)
            .await?;
            Ok(rows.into_iter().map(Into::into).collect())
        })
    }

    fn delete_subscription<'a>(
        &'a self,
        owner: &'a Owner,
        id: &'a str,
    ) -> BoxFuture<'a, WebhookStoreResult<bool>> {
        Box::pin(async move {
            let Ok(id) = Uuid::parse_str(id) else {
                return Ok(false);
            };
            let result =
                sqlx::query("DELETE FROM webhook_subscriptions WHERE user_id=$1 AND id=$2")
                    .bind(account(owner)?)
                    .bind(id)
                    .execute(&self.db)
                    .await?;
            Ok(result.rows_affected() > 0)
        })
    }

    fn enqueue<'a>(
        &'a self,
        event_type: &'a str,
        payload: &'a str,
        audience: &'a Audience,
        at: OffsetDateTime,
    ) -> BoxFuture<'a, WebhookStoreResult<u64>> {
        Box::pin(async move {
            let Audience::Users(users) = audience else {
                return Err("Foxytail has no tenants".into());
            };
            let users = users
                .iter()
                .map(|user| Uuid::parse_str(user))
                .collect::<Result<Vec<_>, _>>()?;
            let result = sqlx::query("INSERT INTO webhook_deliveries(id,subscription_id,event_type,payload,status,attempts,next_attempt_at,created_at) SELECT 'msg_'||replace(gen_random_uuid()::text,'-',''),id,$1,$2,'pending',0,$3,$3 FROM webhook_subscriptions WHERE user_id=ANY($4) AND disabled_at IS NULL AND $1=ANY(event_types)")
                .bind(event_type)
                .bind(payload)
                .bind(at)
                .bind(&users)
                .execute(&self.db)
                .await?;
            Ok(result.rows_affected())
        })
    }

    fn claim_due(
        &self,
        at: OffsetDateTime,
        limit: usize,
        lease_until: OffsetDateTime,
    ) -> BoxFuture<'_, WebhookStoreResult<Vec<DueDelivery>>> {
        Box::pin(async move {
            let rows: Vec<DueRow> = sqlx::query_as("UPDATE webhook_deliveries d SET next_attempt_at=$3 FROM webhook_subscriptions s WHERE s.id=d.subscription_id AND s.disabled_at IS NULL AND d.id IN (SELECT id FROM webhook_deliveries WHERE status='pending' AND next_attempt_at<=$1 ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED) RETURNING d.id,d.subscription_id::text AS subscription_id,s.url,s.secret,d.payload,d.attempts,d.created_at")
                .bind(at)
                .bind(i64::try_from(limit)?)
                .bind(lease_until)
                .fetch_all(&self.db)
                .await?;
            rows.into_iter()
                .map(|row| {
                    Ok(DueDelivery {
                        attempts: u32::try_from(row.attempts)?,
                        id: row.id,
                        subscription_id: row.subscription_id,
                        url: row.url,
                        secret: row.secret,
                        payload: row.payload,
                        created_at: row.created_at,
                    })
                })
                .collect()
        })
    }

    fn record_success<'a>(
        &'a self,
        id: &'a str,
        status: u16,
        at: OffsetDateTime,
    ) -> BoxFuture<'a, WebhookStoreResult<()>> {
        Box::pin(async move {
            sqlx::query("WITH delivered AS (UPDATE webhook_deliveries SET status='delivered',attempts=attempts+1,last_attempt_at=$2,last_status=$3,last_error=NULL,next_attempt_at=NULL WHERE id=$1 RETURNING subscription_id) UPDATE webhook_subscriptions SET failing_since=NULL WHERE id=(SELECT subscription_id FROM delivered)")
                .bind(id)
                .bind(at)
                .bind(i32::from(status))
                .execute(&self.db)
                .await?;
            Ok(())
        })
    }

    fn record_failure<'a>(
        &'a self,
        id: &'a str,
        attempt: FailedAttempt,
    ) -> BoxFuture<'a, WebhookStoreResult<Option<DisabledSubscription>>> {
        Box::pin(async move {
            let mut transaction = self.db.begin().await?;
            let error: String = attempt.error.chars().take(500).collect();
            let subscription: Uuid = sqlx::query_scalar("UPDATE webhook_deliveries SET attempts=attempts+1,last_attempt_at=$2,last_status=$3,last_error=$4,next_attempt_at=$5,status=CASE WHEN $5::timestamptz IS NULL THEN 'failed' ELSE 'pending' END WHERE id=$1 RETURNING subscription_id")
                .bind(id)
                .bind(attempt.at)
                .bind(attempt.status.map(i32::from))
                .bind(&error)
                .bind(attempt.next_attempt_at)
                .fetch_one(&mut *transaction)
                .await?;
            let disabled: Option<DisabledRow> = sqlx::query_as("UPDATE webhook_subscriptions SET failing_since=coalesce(failing_since,$2),disabled_at=CASE WHEN coalesce(failing_since,$2)<=$3 THEN $2 ELSE disabled_at END WHERE id=$1 AND disabled_at IS NULL RETURNING user_id,url,disabled_at")
                .bind(subscription)
                .bind(attempt.at)
                .bind(attempt.disable_if_failing_since)
                .fetch_optional(&mut *transaction)
                .await?;
            let disabled = match disabled {
                Some(row) if row.disabled_at.is_some() => {
                    sqlx::query("UPDATE webhook_deliveries SET status='failed',next_attempt_at=NULL WHERE subscription_id=$1 AND status='pending'")
                        .bind(subscription)
                        .execute(&mut *transaction)
                        .await?;
                    Some(DisabledSubscription {
                        subscription_id: subscription.to_string(),
                        owner: Owner {
                            user_id: row.user_id.to_string(),
                            tenant_id: None,
                        },
                        url: row.url,
                    })
                }
                _ => None,
            };
            transaction.commit().await?;
            Ok(disabled)
        })
    }

    fn list_deliveries<'a>(
        &'a self,
        owner: &'a Owner,
        subscription_id: &'a str,
        limit: usize,
        before: Option<DeliveryCursor>,
    ) -> BoxFuture<'a, WebhookStoreResult<Option<Vec<WebhookDelivery>>>> {
        Box::pin(async move {
            let Ok(subscription) = Uuid::parse_str(subscription_id) else {
                return Ok(None);
            };
            let owned: Option<i32> = sqlx::query_scalar(
                "SELECT 1 FROM webhook_subscriptions WHERE user_id=$1 AND id=$2",
            )
            .bind(account(owner)?)
            .bind(subscription)
            .fetch_optional(&self.db)
            .await?;
            if owned.is_none() {
                return Ok(None);
            }
            let (before_at, before_id) = before
                .map(|cursor| (Some(cursor.created_at), cursor.id))
                .unwrap_or((None, String::new()));
            let rows: Vec<DeliveryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT {DELIVERY_COLUMNS} FROM webhook_deliveries WHERE subscription_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3)) ORDER BY created_at DESC,id DESC LIMIT $4"
            )))
            .bind(subscription)
            .bind(before_at)
            .bind(before_id)
            .bind(i64::try_from(limit)?)
            .fetch_all(&self.db)
            .await?;
            Ok(Some(
                rows.into_iter()
                    .map(WebhookDelivery::try_from)
                    .collect::<Result<_, _>>()?,
            ))
        })
    }

    fn redeliver<'a>(
        &'a self,
        owner: &'a Owner,
        delivery_id: &'a str,
        at: OffsetDateTime,
    ) -> BoxFuture<'a, WebhookStoreResult<Option<WebhookDelivery>>> {
        Box::pin(async move {
            let row: Option<DeliveryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "WITH source AS (SELECT d.subscription_id,d.event_type,d.payload FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id=d.subscription_id WHERE d.id=$2 AND s.user_id=$1), enabled AS (UPDATE webhook_subscriptions SET disabled_at=NULL,failing_since=NULL WHERE id=(SELECT subscription_id FROM source)) INSERT INTO webhook_deliveries(id,subscription_id,event_type,payload,status,attempts,next_attempt_at,created_at) SELECT $3,subscription_id,event_type,payload,'pending',0,$4,$4 FROM source RETURNING {DELIVERY_COLUMNS}"
            )))
            .bind(account(owner)?)
            .bind(delivery_id)
            .bind(message_id())
            .bind(at)
            .fetch_optional(&self.db)
            .await?;
            row.map(WebhookDelivery::try_from).transpose()
        })
    }

    fn delete_deliveries_before(
        &self,
        before: OffsetDateTime,
    ) -> BoxFuture<'_, WebhookStoreResult<u64>> {
        Box::pin(async move {
            let result = sqlx::query(
                "DELETE FROM webhook_deliveries WHERE created_at<$1 AND status<>'pending'",
            )
            .bind(before)
            .execute(&self.db)
            .await?;
            Ok(result.rows_affected())
        })
    }
}
