use super::{Coverage, identities};
use crate::{error::ApiResult, metadata::providers::Patch};

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    source: &Patch,
    protected: bool,
    resolution: Option<i16>,
) -> ApiResult<Option<Coverage>> {
    let Some(ids) = identities::matching(source, &["movie"]) else {
        return Ok(None);
    };
    let items=sqlx::query_scalar(r#"
        WITH expected(namespace,external_id) AS (SELECT * FROM unnest($1::text[],$2::text[])),
        matching AS (SELECT DISTINCT known.movie_id FROM movie_identifiers known JOIN expected USING(namespace,external_id))
        SELECT m.item_id FROM matching candidate JOIN movie_items m ON m.movie_id=candidate.movie_id
        JOIN items i ON i.id=m.item_id JOIN libraries l ON l.id=i.library_id
        WHERE m.extra_type IS NULL AND i.kind='movie' AND l.available AND (NOT l.protected OR $3)
          AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available
                     AND ($4::smallint IS NULL OR video_resolution_class(f.video_resolution)=$4))
          AND NOT EXISTS(SELECT 1 FROM movie_identifiers known JOIN expected e ON e.namespace=known.namespace
                         WHERE known.movie_id=m.movie_id AND known.external_id<>e.external_id)
        ORDER BY i.id LIMIT 1000 FOR SHARE OF l
    "#).bind(ids.namespaces).bind(ids.values).bind(protected).bind(resolution).fetch_all(connection).await?;
    Ok(Some(Coverage {
        complete: !items.is_empty(),
        items,
        episodes: Vec::new(),
    }))
}
