pub mod new_episodes;

use crate::{
    AppState,
    auth::{self, Identity},
    catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum HomeRowKind {
    ContinueWatching,
    Reading,
    NewEpisodes,
    Watchlist,
    Movies,
    Series,
    Music,
    Books,
    Collection,
}

const BUILT_IN: [HomeRowKind; 8] = [
    HomeRowKind::ContinueWatching,
    HomeRowKind::Reading,
    HomeRowKind::NewEpisodes,
    HomeRowKind::Watchlist,
    HomeRowKind::Movies,
    HomeRowKind::Series,
    HomeRowKind::Music,
    HomeRowKind::Books,
];

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct HomeRowChoice {
    pub kind: HomeRowKind,
    pub collection_id: Option<Uuid>,
    pub hidden: bool,
}

impl HomeRowChoice {
    fn key(&self) -> (HomeRowKind, Option<Uuid>) {
        (self.kind, self.collection_id)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct HomeRow {
    pub kind: HomeRowKind,
    pub collection_id: Option<Uuid>,
    pub name: Option<String>,
    pub hidden: bool,
}

#[derive(Serialize, ToSchema)]
pub struct HomeLayout {
    pub rows: Vec<HomeRow>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct HomeLayoutInput {
    #[schema(max_items = 1000)]
    pub rows: Vec<HomeRowChoice>,
}

fn arrange(stored: &[HomeRowChoice], collections: Vec<(Uuid, String)>) -> Vec<HomeRow> {
    let mut remaining: Vec<HomeRow> = BUILT_IN
        .iter()
        .map(|kind| HomeRow {
            kind: *kind,
            collection_id: None,
            name: None,
            hidden: false,
        })
        .chain(collections.into_iter().map(|(id, name)| HomeRow {
            kind: HomeRowKind::Collection,
            collection_id: Some(id),
            name: Some(name),
            hidden: false,
        }))
        .collect();
    let mut rows = Vec::with_capacity(remaining.len());
    for choice in stored {
        if let Some(index) = remaining
            .iter()
            .position(|row| (row.kind, row.collection_id) == choice.key())
        {
            let row = remaining.remove(index);
            rows.push(HomeRow {
                hidden: choice.hidden,
                ..row
            });
        }
    }
    rows.append(&mut remaining);
    rows
}

async fn stored(connection: &mut PgConnection, profile: Uuid) -> ApiResult<Vec<HomeRowChoice>> {
    Ok(sqlx::query_as(
        "SELECT kind,collection_id,hidden FROM home_rows WHERE profile_id=$1 ORDER BY position",
    )
    .bind(profile)
    .fetch_all(connection)
    .await?)
}

async fn layout(connection: &mut PgConnection, identity: &Identity) -> ApiResult<HomeLayout> {
    let stored = stored(connection, identity.profile_id).await?;
    let collections = format!(
        "SELECT c.id,c.name FROM collections c JOIN libraries l ON l.id=c.library_id WHERE c.profile_id=$2 AND {} ORDER BY lower(c.name),c.id",
        catalog::ACCESS
    );
    let collections: Vec<(Uuid, String)> = sqlx::query_as(sqlx::AssertSqlSafe(collections))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(connection)
        .await?;
    Ok(HomeLayout {
        rows: arrange(&stored, collections),
    })
}

#[utoipa::path(
    get,
    path = "/settings/home",
    operation_id = "get_home_layout",
    tag = "settings",
    summary = "Get the Home rows",
    description = "Lists the rows of the caller's Home screen in their order, including the hidden ones.",
    responses((status = 200, description = "OK", body = HomeLayout)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "settings", "synonyms": ["start page", "home screen", "shelves"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<HomeLayout>> {
    let identity = auth::authenticate(&state, &headers).await?;
    Ok(Json(
        layout(&mut *state.db.acquire().await?, &identity).await?,
    ))
}

#[utoipa::path(
    put,
    path = "/settings/home",
    operation_id = "update_home_layout",
    tag = "settings",
    summary = "Change the Home rows",
    description = "Sets the order of the caller's Home rows and which of them are hidden, on every device. Rows that are left out follow after the others.",
    request_body = HomeLayoutInput,
    responses((status = 200, description = "OK", body = HomeLayout)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "settings", "synonyms": ["start page", "reorder", "hide"]})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<HomeLayoutInput>,
) -> ApiResult<Json<HomeLayout>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM profiles WHERE id=$1 FOR UPDATE")
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    let known = layout(&mut tx, &identity).await?.rows;
    let listed = |choice: &HomeRowChoice| {
        known
            .iter()
            .any(|row| (row.kind, row.collection_id) == choice.key())
    };
    let repeated = input.rows.iter().enumerate().any(|(index, choice)| {
        input.rows[..index]
            .iter()
            .any(|earlier| earlier.key() == choice.key())
    });
    if repeated || !input.rows.iter().all(listed) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_home_layout"));
    }
    let kept: Vec<HomeRowChoice> = stored(&mut tx, identity.profile_id)
        .await?
        .into_iter()
        .filter(|earlier| {
            input
                .rows
                .iter()
                .all(|choice| choice.key() != earlier.key())
        })
        .collect();
    sqlx::query("DELETE FROM home_rows WHERE profile_id=$1")
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    for (position, choice) in input.rows.iter().chain(&kept).enumerate() {
        sqlx::query("INSERT INTO home_rows(profile_id,position,kind,collection_id,hidden) VALUES($1,$2,$3,$4,$5)")
            .bind(identity.profile_id)
            .bind(position as i32)
            .bind(choice.kind)
            .bind(choice.collection_id)
            .bind(choice.hidden)
            .execute(&mut *tx)
            .await?;
    }
    let layout = layout(&mut tx, &identity).await?;
    tx.commit().await?;
    Ok(Json(layout))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(kind: HomeRowKind, collection_id: Option<Uuid>, hidden: bool) -> HomeRowChoice {
        HomeRowChoice {
            kind,
            collection_id,
            hidden,
        }
    }

    #[test]
    fn a_new_home_shows_every_row() {
        let collection = Uuid::new_v4();
        let rows = arrange(&[], vec![(collection, "Christmas".into())]);
        assert_eq!(rows.len(), BUILT_IN.len() + 1);
        assert!(rows.iter().all(|row| !row.hidden));
        assert_eq!(rows[0].kind, HomeRowKind::ContinueWatching);
        assert_eq!(rows.last().unwrap().collection_id, Some(collection));
        assert_eq!(rows.last().unwrap().name.as_deref(), Some("Christmas"));
    }

    #[test]
    fn stored_choices_come_first_and_deleted_collections_disappear() {
        let kept = Uuid::new_v4();
        let added = Uuid::new_v4();
        let stored = [
            choice(HomeRowKind::Collection, Some(kept), false),
            choice(HomeRowKind::Collection, Some(Uuid::new_v4()), false),
            choice(HomeRowKind::Music, None, true),
        ];
        let rows = arrange(
            &stored,
            vec![(kept, "Kept".into()), (added, "Added".into())],
        );
        assert_eq!(rows.len(), BUILT_IN.len() + 2);
        assert_eq!(rows[0].collection_id, Some(kept));
        assert_eq!((rows[1].kind, rows[1].hidden), (HomeRowKind::Music, true));
        assert_eq!(rows[2].kind, HomeRowKind::ContinueWatching);
        assert_eq!(rows.last().unwrap().collection_id, Some(added));
        assert_eq!(rows.iter().filter(|row| row.hidden).count(), 1);
    }
}
