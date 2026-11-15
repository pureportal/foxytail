DROP FUNCTION item_category(uuid, text, boolean);

CREATE FUNCTION item_category(item uuid, item_kind text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN item_kind = 'anime' THEN 'anime'
        WHEN item_kind = 'movie' THEN CASE WHEN EXISTS(
            SELECT 1 FROM movie_items m JOIN movie_works w ON w.id = m.movie_id
            WHERE m.item_id = item AND title_is_anime('movie', w.external_ids)
        ) THEN 'anime' ELSE 'standard' END
        WHEN item_kind = 'series' THEN CASE WHEN EXISTS(
            SELECT 1 FROM tv_episode_items m
            JOIN tv_episodes e ON e.id = m.episode_id
            JOIN tv_series s ON s.id = e.series_id
            WHERE m.item_id = item AND (s.kind = 'anime' OR title_is_anime('tv', s.external_ids))
        ) THEN 'anime' ELSE 'standard' END
    END
$$;
