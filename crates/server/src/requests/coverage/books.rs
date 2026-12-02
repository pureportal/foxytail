use super::Coverage;
use crate::{error::ApiResult, metadata::providers::Patch};

type BookEntry = (uuid::Uuid, Option<f64>, Vec<String>, Vec<String>);

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: uuid::Uuid,
    kind: &str,
    source: &Patch,
    protected: bool,
) -> ApiResult<Option<Coverage>> {
    let Some(title) = source.fields["title"].as_str() else {
        return Ok(None);
    };
    let titles: Vec<String> = std::iter::once(title)
        .chain(
            source.fields["edition_titles"]
                .as_object()
                .into_iter()
                .flat_map(|titles| titles.values().filter_map(serde_json::Value::as_str)),
        )
        .map(str::to_lowercase)
        .collect();
    let wanted: Vec<String> = sqlx::query_scalar("SELECT languages FROM requests WHERE id=$1")
        .bind(request)
        .fetch_one(&mut *connection)
        .await?;
    let author = source.fields["author"].as_str();
    let series = matches!(kind, "comic" | "manga");
    let kinds = if series {
        ["comic", "manga"]
    } else {
        ["book", "children"]
    };
    let candidates: Vec<BookEntry> = sqlx::query_as(r#"
        SELECT b.item_id,b.volume,b.languages,b.authors FROM book_entries b JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=b.library_id
        WHERE i.kind=ANY($1) AND l.available AND (NOT l.protected OR $4)
          AND (CASE WHEN $3 THEN lower(coalesce(b.series,b.title))=ANY($2) ELSE lower(b.title)=ANY($2) END)
          AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id AND f.available)
        ORDER BY b.volume NULLS LAST,b.item_id LIMIT 1000 FOR SHARE OF l
    "#)
    .bind(&kinds[..])
    .bind(&titles)
    .bind(series)
    .bind(protected)
    .fetch_all(connection)
    .await?;
    let found: Vec<(uuid::Uuid, Option<f64>, Vec<String>)> = candidates
        .into_iter()
        .filter(|(_, _, _, authors)| {
            author.is_none_or(|author| {
                authors.is_empty()
                    || authors
                        .iter()
                        .any(|written| crate::books::index::same_author(written, author))
            })
        })
        .map(|(item, volume, languages, _)| (item, volume, languages))
        .collect();
    let volumes: std::collections::HashSet<u64> = found
        .iter()
        .filter_map(|(_, volume, _)| {
            volume
                .filter(|volume| volume.fract() == 0.0)
                .map(|volume| volume as u64)
        })
        .collect();
    let complete = match source.fields["volume_count"].as_u64().filter(|_| series) {
        Some(count) => (1..=count).all(|volume| volumes.contains(&volume)),
        None => !found.is_empty(),
    } && wanted.iter().all(|language| {
        found
            .iter()
            .any(|(_, _, languages)| languages.contains(language))
    });
    Ok(Some(Coverage {
        complete,
        items: found.into_iter().map(|(item, _, _)| item).collect(),
        episodes: Vec::new(),
    }))
}
