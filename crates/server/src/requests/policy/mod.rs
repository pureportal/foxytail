pub mod api;
pub mod profiles;
pub(crate) mod quota;
pub(crate) mod storage;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Serialize, sqlx::FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestPolicy {
    pub profile_id: Uuid,
    pub protected: bool,
    pub daily_limit: Option<i32>,
    pub auto_approve: bool,
    pub revision: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestQuotaUsage {
    pub policy: RequestPolicy,
    pub used: i64,
    pub remaining: Option<i64>,
    pub next_available_at: Option<DateTime<Utc>>,
    pub server_time: DateTime<Utc>,
}

#[derive(Default, Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct RequestPolicyScope {
    #[serde(default)]
    pub protected: bool,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct RequestPolicyInput {
    pub revision: i64,
    pub daily_limit: Option<i32>,
    pub auto_approve: bool,
}
