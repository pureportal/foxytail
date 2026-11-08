use crate::catalog::{ACCESS, ITEM_VALUE};

pub(super) fn page(group_series: bool) -> String {
    let selection = if group_series {
        "SELECT created_at,id FROM (SELECT filtered.created_at,filtered.id,row_number() OVER (
            PARTITION BY coalesce(series.series_id,filtered.id)
            ORDER BY filtered.created_at DESC,filtered.id DESC) AS rank
            FROM filtered LEFT JOIN (
                SELECT DISTINCT ON (m.item_id) m.item_id,e.series_id
                FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id
                ORDER BY m.item_id,e.id
            ) series ON series.item_id=filtered.id) ranked WHERE rank=1"
    } else {
        "SELECT created_at,id FROM filtered"
    };
    format!(
        "WITH filtered AS (
            SELECT i.created_at,i.id FROM items i JOIN libraries l ON l.id=i.library_id
            LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2
            WHERE {ACCESS}
                AND ($4='' OR i.search_document @@ websearch_to_tsquery('simple',$4)
                    OR i.title ILIKE $5 OR i.metadata->>'series_title' ILIKE $5
                    OR i.search_aliases ILIKE $5 OR i.id IN (
                        SELECT item_id FROM tv_episode_metadata
                        WHERE to_tsvector('simple',search_text) @@ websearch_to_tsquery('simple',$4)
                            OR search_text ILIKE $5))
                AND ($6::uuid IS NULL OR i.library_id=$6)
                AND ($7::text IS NULL OR i.kind=$7)
                AND i.kind NOT IN ('book','children','comic','manga')
                AND (NOT $8 OR EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=$2))
                AND (NOT $9 OR (p.position>0 AND NOT p.watched))
        ), selected AS ({selection}), page AS MATERIALIZED (
            SELECT created_at,id FROM selected
            WHERE ($10::timestamptz IS NULL OR (created_at,id)<($10,$11))
            ORDER BY created_at DESC,id DESC LIMIT $12
        )
        SELECT i.created_at,i.id,{ITEM_VALUE} AS item FROM page
        JOIN items i ON i.id=page.id JOIN libraries l ON l.id=i.library_id
        LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2
        ORDER BY i.created_at DESC,i.id DESC"
    )
}
