mod facts;
pub mod push;

use crate::{AppState, ai::sign_in::SignInEnding, auth, error::ApiResult, requests::automatic_sql};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Utc};
use facts::Facts;
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

const INBOX_LIMIT: i64 = 200;

#[derive(
    Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema, sqlx::Type,
)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum NotificationKind {
    Ready,
    NewEpisode,
    Approval,
    SignInEnding,
}

impl NotificationKind {
    fn for_administrators(self) -> bool {
        matches!(self, Self::Approval | Self::SignInEnding)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Notification {
    pub id: Uuid,
    pub kind: NotificationKind,
    pub title: String,
    pub text: String,
    pub poster: Option<String>,
    pub movie_id: Option<Uuid>,
    pub series_id: Option<Uuid>,
    pub request_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub read: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct NotificationChoices {
    pub ready: bool,
    pub new_episode: bool,
    pub approval: bool,
}

impl NotificationChoices {
    fn by_kind(&self) -> [(NotificationKind, bool); 3] {
        [
            (NotificationKind::Ready, self.ready),
            (NotificationKind::NewEpisode, self.new_episode),
            (NotificationKind::Approval, self.approval),
        ]
    }
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReadNotifications {
    pub marked: u64,
}

fn wanted_sql(profile: &str, kind: &str) -> String {
    format!(
        "NOT EXISTS(SELECT 1 FROM muted_notifications muted WHERE muted.profile_id={profile} AND muted.kind='{kind}')"
    )
}

#[utoipa::path(
    get,
    path = "/notifications",
    operation_id = "list_notifications",
    tag = "notifications",
    summary = "List notifications",
    description = "Lists what is ready to watch, which followed series have new episodes, which requests need an administrator's approval and when the server's AI sign-in ends soon, newest first.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<Notification>)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["inbox", "news", "what is new", "alerts"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<Notification>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "{} WHERE n.profile_id=$1 AND (NOT n.protected OR $2) AND (n.kind NOT IN ('approval','sign_in_ending') OR $3) ORDER BY n.created_at DESC,n.id LIMIT $4",
        facts::SELECT
    );
    let facts: Vec<Facts> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(identity.admin)
        .bind(INBOX_LIMIT)
        .fetch_all(&state.db)
        .await?;
    let notifications = facts.into_iter().map(Notification::from).collect();
    Ok(Json(
        page.apply(notifications, |entry: &Notification| entry.id)?,
    ))
}

#[utoipa::path(
    post,
    path = "/notifications/read",
    operation_id = "mark_notifications_read",
    tag = "notifications",
    summary = "Mark all notifications as read",
    description = "Marks every notification of the current person as read.",
    responses((status = 200, description = "OK", body = ReadNotifications)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests"})))
)]
pub async fn mark_read(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<ReadNotifications>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let marked = sqlx::query("UPDATE notifications SET read_at=now() WHERE profile_id=$1 AND read_at IS NULL AND (NOT protected OR $2)")
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .execute(&state.db)
        .await?
        .rows_affected();
    Ok(Json(ReadNotifications { marked }))
}

async fn choices(state: &AppState, profile: Uuid) -> ApiResult<NotificationChoices> {
    let muted: Vec<NotificationKind> =
        sqlx::query_scalar("SELECT kind FROM muted_notifications WHERE profile_id=$1")
            .bind(profile)
            .fetch_all(&state.db)
            .await?;
    let wanted = |kind| !muted.contains(&kind);
    Ok(NotificationChoices {
        ready: wanted(NotificationKind::Ready),
        new_episode: wanted(NotificationKind::NewEpisode),
        approval: wanted(NotificationKind::Approval),
    })
}

#[utoipa::path(
    get,
    path = "/settings/notifications",
    operation_id = "get_notification_choices",
    tag = "notifications",
    summary = "Get notification choices",
    description = "Shows which kinds of notifications the current person gets.",
    responses((status = 200, description = "OK", body = NotificationChoices)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "account"})))
)]
pub async fn inspect_choices(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<NotificationChoices>> {
    let identity = auth::authenticate(&state, &headers).await?;
    Ok(Json(choices(&state, identity.profile_id).await?))
}

#[utoipa::path(
    put,
    path = "/settings/notifications",
    operation_id = "update_notification_choices",
    tag = "notifications",
    summary = "Change notification choices",
    description = "Sets which kinds of notifications the current person gets, on all their devices.",
    request_body = NotificationChoices,
    responses((status = 200, description = "OK", body = NotificationChoices)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "account"})))
)]
pub async fn update_choices(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NotificationChoices>,
) -> ApiResult<Json<NotificationChoices>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    for (kind, wanted) in input.by_kind() {
        let query = if wanted {
            "DELETE FROM muted_notifications WHERE profile_id=$1 AND kind=$2"
        } else {
            "INSERT INTO muted_notifications(profile_id,kind) VALUES($1,$2) ON CONFLICT DO NOTHING"
        };
        sqlx::query(query)
            .bind(identity.profile_id)
            .bind(kind)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(choices(&state, identity.profile_id).await?))
}

pub(crate) async fn request_ready(
    connection: &mut PgConnection,
    request: Uuid,
) -> sqlx::Result<()> {
    let sql = format!(
        "INSERT INTO notifications(id,profile_id,kind,protected,request_id)
        SELECT gen_random_uuid(),i.profile_id,'ready',r.protected,r.id
        FROM requests r JOIN request_interests i ON i.request_id=r.id
        WHERE r.id=$1 AND r.created_at<now() AND NOT {} AND {}
          AND NOT (r.provider IS NOT DISTINCT FROM 'tmdb:tv' AND EXISTS(SELECT 1 FROM followed_series f WHERE f.profile_id=i.profile_id AND f.tmdb_id=r.external_id))
        ON CONFLICT(profile_id,request_id,kind) WHERE request_id IS NOT NULL
        DO UPDATE SET created_at=now(),read_at=NULL,pushed=false",
        automatic_sql("r"),
        wanted_sql("i.profile_id", "ready")
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn approval_needed(
    connection: &mut PgConnection,
    request: Uuid,
) -> sqlx::Result<()> {
    let sql = format!(
        "INSERT INTO notifications(id,profile_id,kind,request_id)
        SELECT gen_random_uuid(),p.id,'approval',r.id
        FROM requests r CROSS JOIN profiles p JOIN accounts a ON a.id=p.account_id
        WHERE r.id=$1 AND NOT r.protected AND a.admin AND {}
        ON CONFLICT DO NOTHING",
        wanted_sql("p.id", "approval")
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn approval_settled(
    connection: &mut PgConnection,
    request: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM notifications WHERE request_id=$1 AND kind='approval'")
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn sign_in_ending(db: &PgPool, ending: Option<&SignInEnding>) -> sqlx::Result<()> {
    let mut tx = db.begin().await?;
    sqlx::query(
        "DELETE FROM notifications WHERE kind='sign_in_ending' AND ai_provider IS DISTINCT FROM $1",
    )
    .bind(ending.map(|ending| ending.provider.id()))
    .execute(&mut *tx)
    .await?;
    if let Some(ending) = ending {
        sqlx::query("INSERT INTO notifications(id,profile_id,kind,ai_provider,renew_by) SELECT gen_random_uuid(),p.id,'sign_in_ending',$1,$2 FROM profiles p JOIN accounts a ON a.id=p.account_id WHERE a.admin ON CONFLICT(profile_id) WHERE ai_provider IS NOT NULL DO UPDATE SET renew_by=excluded.renew_by")
            .bind(ending.provider.id())
            .bind(ending.renew_by)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await
}

pub(crate) async fn episodes_arrived(state: &AppState, library: Uuid) -> sqlx::Result<()> {
    let sql = format!(
        "WITH arrived AS (
            SELECT f.profile_id,f.tmdb_id,e.series_id,n.number AS season,coalesce(e.number,e.absolute_number) AS number,t.title,min(i.created_at) AS added
            FROM tv_series s
            JOIN tv_identifiers known ON known.series_id=s.id AND known.namespace='tmdb:tv'
            JOIN followed_series f ON f.tmdb_id=known.external_id
            JOIN tv_episodes e ON e.series_id=s.id
            LEFT JOIN tv_seasons n ON n.id=e.season_id
            JOIN tv_episode_items m ON m.episode_id=e.id
            JOIN items i ON i.id=m.item_id
            LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=f.profile_id
            LEFT JOIN tracked_episodes t ON t.tmdb_id=f.tmdb_id AND t.season=n.number AND t.episode=e.number
            WHERE s.library_id=$1 AND coalesce(n.number,1)>0
            GROUP BY f.profile_id,f.tmdb_id,f.notified_at,e.id,n.number,t.title
            HAVING min(i.created_at)>f.notified_at AND NOT coalesce(bool_or(p.watched),false)
        ),
        noted AS (
            UPDATE followed_series f SET notified_at=latest.added
            FROM (SELECT profile_id,tmdb_id,max(added) AS added FROM arrived GROUP BY profile_id,tmdb_id) latest
            WHERE f.profile_id=latest.profile_id AND f.tmdb_id=latest.tmdb_id
        )
        INSERT INTO notifications(id,profile_id,kind,protected,series_id,episodes)
        SELECT gen_random_uuid(),a.profile_id,'new_episode',l.protected,a.series_id,
            jsonb_agg(jsonb_build_object('season',a.season,'number',a.number,'title',a.title) ORDER BY a.season NULLS LAST,a.number)
        FROM arrived a JOIN libraries l ON l.id=$1
        WHERE {}
        GROUP BY a.profile_id,a.series_id,l.protected
        ON CONFLICT(profile_id,series_id) WHERE series_id IS NOT NULL AND read_at IS NULL
        DO UPDATE SET episodes=notifications.episodes||excluded.episodes,created_at=now(),pushed=false",
        wanted_sql("a.profile_id", "new_episode")
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(library)
        .execute(&state.db)
        .await?;
    Ok(())
}
