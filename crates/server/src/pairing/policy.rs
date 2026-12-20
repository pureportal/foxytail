use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(tag = "mode", rename_all = "snake_case", deny_unknown_fields)]
pub enum PairingApprovers {
    All,
    #[schema(rename_all = "camelCase")]
    Selected {
        #[schema(max_items = 256)]
        account_ids: Vec<Uuid>,
    },
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PairingPolicy {
    pub enabled: bool,
    pub revision: i64,
    pub approvers: PairingApprovers,
}

#[derive(sqlx::FromRow)]
pub(super) struct PolicyState {
    pub enabled: bool,
    all_accounts: bool,
    revision: i64,
}

pub(super) async fn lock(tx: &mut Transaction<'_, Postgres>) -> ApiResult<PolicyState> {
    Ok(sqlx::query_as(
        "SELECT enabled,all_accounts,revision FROM pairing_policy WHERE id FOR SHARE",
    )
    .fetch_one(&mut **tx)
    .await?)
}

pub(super) fn require_enabled(policy: &PolicyState) -> ApiResult<()> {
    if !policy.enabled {
        return Err(ApiError(StatusCode::FORBIDDEN, "pairing_disabled"));
    }
    Ok(())
}

pub(super) async fn require_approver(
    tx: &mut Transaction<'_, Postgres>,
    policy: &PolicyState,
    account: Uuid,
) -> ApiResult<()> {
    require_enabled(policy)?;
    if !policy.all_accounts {
        let allowed: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM pairing_approvers WHERE account_id=$1)",
        )
        .bind(account)
        .fetch_one(&mut **tx)
        .await?;
        if !allowed {
            return Err(ApiError(StatusCode::FORBIDDEN, "pairing_account_blocked"));
        }
    }
    Ok(())
}

async fn snapshot(
    tx: &mut Transaction<'_, Postgres>,
    policy: PolicyState,
) -> ApiResult<PairingPolicy> {
    let approvers = if policy.all_accounts {
        PairingApprovers::All
    } else {
        PairingApprovers::Selected {
            account_ids: sqlx::query_scalar(
                "SELECT account_id FROM pairing_approvers ORDER BY account_id",
            )
            .fetch_all(&mut **tx)
            .await?,
        }
    };
    Ok(PairingPolicy {
        enabled: policy.enabled,
        revision: policy.revision,
        approvers,
    })
}

#[utoipa::path(
    get,
    path = "/settings/pairing",
    operation_id = "get_pairing_policy",
    tag = "settings",
    summary = "Get device pairing rules",
    description = "Returns who may pair new devices and how long device sign-ins last.",
    responses((status = 200, description = "OK", body = PairingPolicy)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<PairingPolicy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let policy = lock(&mut tx).await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let policy = snapshot(&mut tx, policy).await?;
    tx.commit().await?;
    Ok(Json(policy))
}

#[utoipa::path(
    put,
    path = "/settings/pairing",
    operation_id = "update_pairing_policy",
    tag = "settings",
    summary = "Change device pairing rules",
    description = "Sets who may pair new devices and how long device sign-ins last.",
    request_body=PairingPolicy,
    responses((status = 200, description = "OK", body = PairingPolicy)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Sign-in rules are changed by a person in the app"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PairingPolicy>,
) -> ApiResult<Json<PairingPolicy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let (all_accounts, accounts) = match input.approvers {
        PairingApprovers::All => (true, Vec::new()),
        PairingApprovers::Selected { account_ids } => {
            if account_ids.is_empty()
                || account_ids.len() > 256
                || account_ids.iter().collect::<HashSet<_>>().len() != account_ids.len()
            {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "invalid_pairing_accounts",
                ));
            }
            (false, account_ids)
        }
    };
    let mut tx = state.db.begin().await?;
    let policy: PolicyState = sqlx::query_as(
        "SELECT enabled,all_accounts,revision FROM pairing_policy WHERE id FOR UPDATE",
    )
    .fetch_one(&mut *tx)
    .await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_settings()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    if input.revision != policy.revision {
        return Err(ApiError(StatusCode::CONFLICT, "pairing_policy_changed"));
    }
    let existing: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM accounts WHERE id=ANY($1) FOR KEY SHARE")
            .bind(&accounts)
            .fetch_all(&mut *tx)
            .await?;
    if existing.len() != accounts.len() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_pairing_accounts",
        ));
    }
    sqlx::query("DELETE FROM pairing_approvers")
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO pairing_approvers(account_id) SELECT unnest($1::uuid[])")
        .bind(&accounts)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE pairing_policy SET enabled=$1,all_accounts=$2,revision=revision+1 WHERE id",
    )
    .bind(input.enabled)
    .bind(all_accounts)
    .execute(&mut *tx)
    .await?;
    sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=$1 WHERE status IN ('pending','approved') AND (NOT $2 OR (account_id IS NOT NULL AND NOT $3 AND NOT (account_id=ANY($4))))")
        .bind(current.profile_id).bind(input.enabled).bind(all_accounts).bind(&accounts).execute(&mut *tx).await?;
    sqlx::query("UPDATE pairing_invitations i SET cancelled=true WHERE (NOT $1 OR (NOT $2 AND NOT (account_id=ANY($3)))) AND NOT EXISTS(SELECT 1 FROM pairing p WHERE p.invitation_id=i.id AND p.status='consumed')")
        .bind(input.enabled).bind(all_accounts).bind(&accounts).execute(&mut *tx).await?;
    sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=$1 WHERE invitation_id IN (SELECT id FROM pairing_invitations WHERE cancelled) AND status IN ('pending','approved')")
        .bind(current.profile_id).execute(&mut *tx).await?;
    let policy = snapshot(
        &mut tx,
        PolicyState {
            enabled: input.enabled,
            all_accounts,
            revision: policy.revision + 1,
        },
    )
    .await?;
    tx.commit().await?;
    Ok(Json(policy))
}
