use crate::{
    error::{ApiError, ApiResult},
    music::metadata,
    requests::coverage::Coverage,
};
use axum::http::StatusCode;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Receipt {
    acquisition: Uuid,
    expected: Option<i32>,
    journal: Option<Uuid>,
    item: Option<Uuid>,
    metadata: Option<Value>,
    external_ids: Option<Value>,
}

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    group: Uuid,
) -> ApiResult<Coverage> {
    let rows: Vec<Receipt> = sqlx::query_as(r#"
        SELECT a.id AS acquisition,CASE WHEN jsonb_typeof(a.details->'import_selection')='array' THEN jsonb_array_length(a.details->'import_selection') END AS expected,
               j.id AS journal,i.id AS item,i.metadata,i.external_ids
        FROM acquisitions a JOIN libraries l ON l.id=a.library_id
        LEFT JOIN import_journal j ON j.acquisition_id=a.id AND j.state='published'
        LEFT JOIN media_files f ON f.path=j.destination AND f.fingerprint=j.fingerprint AND f.available
        LEFT JOIN items i ON i.id=f.item_id AND i.library_id=a.library_id AND i.kind='music'
        WHERE a.request_id=$1 AND a.status='imported' AND EXISTS(SELECT 1 FROM library_folders lf WHERE lf.library_id=l.id AND lf.kind='music') AND l.available AND NOT l.protected
        ORDER BY a.id,j.id FOR SHARE OF a,l
    "#).bind(request).fetch_all(connection).await?;
    let mut acquisition = None;
    let mut expected = 0;
    let mut journals = HashSet::new();
    let mut items = Vec::new();
    let mut partial = Vec::new();
    for row in rows {
        if acquisition.is_some_and(|previous| previous != row.acquisition) {
            if expected > 0 && journals.len() == expected as usize {
                return Ok(Coverage {
                    items,
                    episodes: Vec::new(),
                    complete: true,
                });
            }
            partial.append(&mut items);
            journals.clear();
        }
        let count = row.expected.filter(|count| *count > 0).ok_or(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_import_receipt",
        ))?;
        acquisition = Some(row.acquisition);
        expected = count;
        let (Some(journal), Some(item), Some(fields), Some(ids)) =
            (row.journal, row.item, row.metadata, row.external_ids)
        else {
            continue;
        };
        let (identity, review) =
            metadata::reference(&fields, &ids, "musicbrainz_releasegroupid", "release-group");
        if review || identity.is_some_and(|value| value != group) {
            continue;
        }
        journals.insert(journal);
        items.push(item);
    }
    let complete = expected > 0 && journals.len() == expected as usize;
    if !complete {
        partial.append(&mut items);
        items = partial;
        items.sort_unstable();
        items.dedup();
    }
    Ok(Coverage {
        items,
        episodes: Vec::new(),
        complete,
    })
}
