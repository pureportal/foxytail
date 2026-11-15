CREATE FUNCTION title_is_anime(title_entity text, title_external_ids jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS(
        SELECT 1
        FROM title_details d
        WHERE d.provider = 'tmdb'
            AND d.entity = title_entity
            AND d.provider_id = title_external_ids->('tmdb:' || title_entity)->>'id'
            AND d.details->'genres' ? 'Animation'
            AND d.details->>'original_language' = 'ja'
    )
$$;

CREATE FUNCTION item_category(item uuid, item_kind text, item_protected boolean) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN item_kind = 'anime' THEN 'anime'
        WHEN item_kind = 'movie' THEN CASE WHEN NOT item_protected AND EXISTS(
            SELECT 1 FROM movie_items m JOIN movie_works w ON w.id = m.movie_id
            WHERE m.item_id = item AND title_is_anime('movie', w.external_ids)
        ) THEN 'anime' ELSE 'standard' END
        WHEN item_kind = 'series' THEN CASE WHEN EXISTS(
            SELECT 1 FROM tv_episode_items m
            JOIN tv_episodes e ON e.id = m.episode_id
            JOIN tv_series s ON s.id = e.series_id
            WHERE m.item_id = item AND (s.kind = 'anime' OR (NOT item_protected AND title_is_anime('tv', s.external_ids)))
        ) THEN 'anime' ELSE 'standard' END
    END
$$;
