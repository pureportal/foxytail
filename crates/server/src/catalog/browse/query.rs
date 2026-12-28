use super::{CatalogSection, CatalogSort};
use crate::artwork::{models::ArtworkKind, reference};
use crate::catalog::{
    ACCESS, AGE_ALLOWED, ITEM_VALUE,
    filters::{category, title_match},
};
use crate::metadata::details::names_sql;

const BOOK_KINDS: &str = "('book','children','comic','manga')";

fn movie_anime() -> String {
    format!(
        "EXISTS(SELECT 1 FROM movie_works w WHERE w.id=m.movie_id AND {})",
        category::anime("movie", "w.external_ids")
    )
}

fn series_anime() -> String {
    format!(
        "(i.kind='anime' OR EXISTS(SELECT 1 FROM tv_series s WHERE s.id=series.series_id AND (s.kind='anime' OR {})))",
        category::anime("tv", "s.external_ids")
    )
}

fn section_condition(section: Option<CatalogSection>) -> String {
    let Some(section) = section else {
        return "true".into();
    };
    match section {
        CatalogSection::Movies => "NOT l.protected AND i.kind='movie'".into(),
        CatalogSection::MoviesTv => {
            format!(
                "NOT l.protected AND i.kind='movie' AND NOT {}",
                movie_anime()
            )
        }
        CatalogSection::MoviesAnime => {
            format!("NOT l.protected AND i.kind='movie' AND {}", movie_anime())
        }
        CatalogSection::Series => "NOT l.protected AND i.kind IN ('series','anime')".into(),
        CatalogSection::SeriesTv => format!(
            "NOT l.protected AND i.kind IN ('series','anime') AND NOT {}",
            series_anime()
        ),
        CatalogSection::SeriesAnime => format!(
            "NOT l.protected AND i.kind IN ('series','anime') AND {}",
            series_anime()
        ),
        CatalogSection::Books => format!("NOT l.protected AND i.kind IN {BOOK_KINDS}"),
        CatalogSection::Music => "NOT l.protected AND i.kind='music'".into(),
        CatalogSection::Adult => "l.protected".into(),
    }
}

fn sort_number(sort: CatalogSort) -> &'static str {
    match sort {
        CatalogSort::Added => "(-extract(epoch FROM k.added))::float8",
        CatalogSort::Title => "0::float8",
        CatalogSort::Year => {
            "coalesce(-coalesce(w.year,r.year,b.year,
                (SELECT substring(d.details->>'release_date' FROM '^[0-9]{4}')::integer FROM title_details d
                    WHERE d.provider='tmdb' AND d.entity='tv' AND d.provider_id=s.external_ids->'tmdb:tv'->>'id'),
                CASE WHEN i.metadata->>'year' ~ '^[0-9]{1,4}$' THEN (i.metadata->>'year')::integer END)::float8,
                'Infinity'::float8)"
        }
        CatalogSort::Listed => {
            "coalesce(
                (SELECT e.position::float8 FROM collection_entries e WHERE e.collection_id=$15
                    AND (e.item_id=k.id OR e.movie_id=k.movie_id OR e.series_id=k.series_id OR e.release_id=k.release_id)
                    ORDER BY e.position LIMIT 1),
                (SELECT (-extract(epoch FROM x.created_at))::float8 FROM watchlist x WHERE x.profile_id=$2
                    AND (x.movie_id=k.movie_id OR x.series_id=k.series_id) LIMIT 1),
                'Infinity'::float8)"
        }
    }
}

pub(super) fn page(
    group_titles: bool,
    section: Option<CatalogSection>,
    sort: CatalogSort,
) -> String {
    let (selection, sort_text, title) = if group_titles {
        (
            "SELECT DISTINCT ON (title_id) id,series_id,movie_id,release_id,
                max(created_at) OVER (PARTITION BY title_id) AS added,
                count(*) OVER (PARTITION BY title_id) AS group_size
            FROM filtered ORDER BY title_id,extra,created_at DESC,id DESC",
            "coalesce(s.sort_title,w.sort_title,r.sort_title,b.sort_title,i.sort_title)",
            "coalesce(to_jsonb(coalesce(s.title,w.title,r.title)),value.item->'title')",
        )
    } else {
        (
            "SELECT id,series_id,movie_id,release_id,created_at AS added,NULL::bigint AS group_size FROM filtered",
            "i.sort_title",
            "value.item->'title'",
        )
    };
    let section = section_condition(section);
    let movie_match = title_match(&names_sql("movie", "w.title", "w.external_ids"), "$4");
    let series_match = title_match(&names_sql("tv", "s.title", "s.external_ids"), "$4");
    let number = sort_number(sort);
    let release_artwork = reference::sql(ArtworkKind::Release);
    format!(
        "WITH filtered AS (
            SELECT i.created_at,i.id,series.series_id,m.movie_id,t.release_id,
                coalesce(series.series_id,m.movie_id,t.release_id,i.id) AS title_id,
                m.extra_type IS NOT NULL AS extra
            FROM items i JOIN libraries l ON l.id=i.library_id
            LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2
            LEFT JOIN (
                SELECT DISTINCT ON (x.item_id) x.item_id,e.series_id
                FROM tv_episode_items x JOIN tv_episodes e ON e.id=x.episode_id
                ORDER BY x.item_id,e.id
            ) series ON series.item_id=i.id
            LEFT JOIN movie_items m ON m.item_id=i.id
            LEFT JOIN music_tracks t ON t.item_id=i.id
            WHERE {ACCESS} AND {AGE_ALLOWED}
                AND ($4='' OR i.search_document @@ websearch_to_tsquery('simple',$4)
                    OR i.title ILIKE $5 OR i.metadata->>'series_title' ILIKE $5
                    OR m.movie_id IN (SELECT w.id FROM movie_works w WHERE {movie_match}>0)
                    OR series.series_id IN (SELECT s.id FROM tv_series s WHERE {series_match}>0)
                    OR i.metadata->>'album' ILIKE $5
                    OR i.search_aliases ILIKE $5 OR i.id IN (
                        SELECT item_id FROM tv_episode_metadata
                        WHERE to_tsvector('simple',search_text) @@ websearch_to_tsquery('simple',$4)
                            OR search_text ILIKE $5))
                AND ($6::uuid IS NULL OR i.library_id=$6)
                AND {section}
                AND (NOT $7 OR EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=$2))
                AND (NOT $8 OR (p.position>0 AND NOT p.watched))
                AND (NOT $9 OR (coalesce(p.position,0)=0 AND NOT coalesce(p.watched,false)
                    AND NOT EXISTS(SELECT 1 FROM book_progress b WHERE b.item_id=i.id AND b.profile_id=$2)))
                AND (NOT $14 OR EXISTS(SELECT 1 FROM watchlist x WHERE x.profile_id=$2
                    AND (x.movie_id=m.movie_id OR x.series_id=series.series_id)))
                AND ($15::uuid IS NULL OR EXISTS(SELECT 1 FROM collection_entries e JOIN collections c ON c.id=e.collection_id
                    WHERE c.id=$15 AND c.profile_id=$2
                    AND (e.item_id=i.id OR e.movie_id=m.movie_id OR e.series_id=series.series_id OR e.release_id=t.release_id)))
        ), titles AS ({selection}), keyed AS (
            SELECT k.id,k.series_id,k.movie_id,k.release_id,k.group_size,{number} AS sort_number,{sort_text} AS sort_text
            FROM titles k JOIN items i ON i.id=k.id JOIN libraries l ON l.id=i.library_id
            LEFT JOIN tv_series s ON s.id=k.series_id
            LEFT JOIN movie_works w ON w.id=k.movie_id
            LEFT JOIN music_releases r ON r.id=k.release_id
            LEFT JOIN book_entries b ON b.item_id=k.id
        ), page AS MATERIALIZED (
            SELECT * FROM keyed
            WHERE ($10::float8 IS NULL OR (sort_number,sort_text,id)>($10,$11,$12))
            ORDER BY sort_number,sort_text,id LIMIT $13
        )
        SELECT page.sort_number,page.sort_text,page.id,value.item || jsonb_build_object(
                'movie_id',page.movie_id,'release_id',page.release_id,'title',{title},'group_size',page.group_size,
                'parent_title',coalesce(s.title,w.title,r.title),
                'watchlisted',EXISTS(SELECT 1 FROM watchlist x WHERE x.profile_id=$2 AND x.movie_id=page.movie_id)
                    OR EXISTS(SELECT 1 FROM watchlist x WHERE x.profile_id=$2 AND x.series_id=page.series_id))
            || CASE WHEN value.item->'artwork'='null'::jsonb AND r.id IS NOT NULL
                THEN jsonb_build_object('artwork',{release_artwork}) ELSE '{{}}'::jsonb END AS item
        FROM page JOIN items i ON i.id=page.id JOIN libraries l ON l.id=i.library_id
        LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2
        LEFT JOIN tv_series s ON s.id=page.series_id
        LEFT JOIN movie_works w ON w.id=page.movie_id
        LEFT JOIN music_releases r ON r.id=page.release_id
        CROSS JOIN LATERAL (SELECT {ITEM_VALUE} AS item) value
        ORDER BY page.sort_number,page.sort_text,page.id"
    )
}
