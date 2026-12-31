use super::{DiscoverItem, DiscoverRequest, DiscoverVersion};
use crate::{
    AppState,
    auth::Identity,
    catalog::{ACCESS, MOVIE_AGE_ALLOWED},
    error::ApiResult,
    movies::catalog::PRESENT,
    television::catalog::series_filter,
};
use std::collections::{BTreeMap, HashMap, HashSet};
use uuid::Uuid;

async fn library_ids(
    state: &AppState,
    identity: &Identity,
    ids: &[String],
    entity: &str,
    restricted: bool,
) -> ApiResult<HashMap<String, Uuid>> {
    let sql = if entity == "movie" {
        format!(
            "SELECT DISTINCT ON (w.external_ids->'tmdb:movie'->>'id') w.external_ids->'tmdb:movie'->>'id',w.id FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {ACCESS} AND {MOVIE_AGE_ALLOWED} AND {PRESENT} AND (NOT l.protected OR $5) AND w.external_ids->'tmdb:movie'->>'id'=ANY($4) ORDER BY w.external_ids->'tmdb:movie'->>'id',l.available DESC,w.id"
        )
    } else {
        format!(
            "SELECT DISTINCT ON (s.external_ids->'tmdb:tv'->>'id') s.external_ids->'tmdb:tv'->>'id',s.id FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {} AND (NOT l.protected OR $5) AND s.external_ids->'tmdb:tv'->>'id'=ANY($4) ORDER BY s.external_ids->'tmdb:tv'->>'id',l.available DESC,s.id",
            series_filter()
        )
    };
    Ok(
        sqlx::query_as::<_, (String, Uuid)>(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(ids)
            .bind(restricted)
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect(),
    )
}

pub(super) async fn annotate(
    state: &AppState,
    identity: &Identity,
    items: &mut [DiscoverItem],
    entity: &str,
    restricted: bool,
) -> ApiResult<()> {
    let ids: Vec<String> = items.iter().map(|item| item.id.clone()).collect();
    let namespace = format!("tmdb:{entity}");
    let available: HashSet<String> = sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT i.external_ids->$1->>'id' FROM items i JOIN libraries l ON l.id=i.library_id WHERE (NOT l.protected OR $3) AND l.available AND i.external_ids->$1->>'id'=ANY($2) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let requests: Vec<(String, Uuid, String, Option<i16>)> = sqlx::query_as(
        "SELECT DISTINCT ON (external_id,resolution) external_id,id,status,resolution FROM requests WHERE provider=$1 AND external_id=ANY($2) AND NOT upgrade AND protected=$3 AND (NOT protected OR profile_id=$4) AND status NOT IN ('cancelled','rejected') ORDER BY external_id,resolution,created_at DESC",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .bind(identity.profile_id)
    .fetch_all(&state.db)
    .await?;
    let held: Vec<(String, i16)> = sqlx::query_as(
        "SELECT DISTINCT i.external_ids->$1->>'id',video_resolution_class(f.video_resolution) FROM items i JOIN libraries l ON l.id=i.library_id JOIN media_files f ON f.item_id=i.id WHERE (NOT l.protected OR $3) AND l.available AND f.available AND f.video_resolution IS NOT NULL AND i.external_ids->$1->>'id'=ANY($2)",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .fetch_all(&state.db)
    .await?;
    let library = library_ids(state, identity, &ids, entity, restricted).await?;
    for item in items {
        item.in_library = available.contains(&item.id);
        item.library_id = library.get(&item.id).copied();
        let mut versions: BTreeMap<u16, DiscoverVersion> = held
            .iter()
            .filter(|(id, _)| *id == item.id)
            .map(|(_, resolution)| {
                let resolution = *resolution as u16;
                (
                    resolution,
                    DiscoverVersion {
                        resolution,
                        held: true,
                        request: None,
                    },
                )
            })
            .collect();
        for (_, id, status, resolution) in requests.iter().filter(|(id, ..)| *id == item.id) {
            let request = DiscoverRequest {
                id: *id,
                status: status.clone(),
                languages: Vec::new(),
            };
            match resolution {
                None => item.request = Some(request),
                Some(resolution) => {
                    let resolution = *resolution as u16;
                    versions
                        .entry(resolution)
                        .or_insert(DiscoverVersion {
                            resolution,
                            held: false,
                            request: None,
                        })
                        .request = Some(request);
                }
            }
        }
        item.versions = versions.into_values().rev().collect();
    }
    Ok(())
}
