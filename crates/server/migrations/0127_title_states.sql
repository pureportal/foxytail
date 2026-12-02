CREATE TABLE title_states (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title_key text NOT NULL CHECK (length(title_key) BETWEEN 1 AND 1000),
    watched boolean NOT NULL DEFAULT false,
    favorite boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, title_key)
);
CREATE INDEX title_states_key ON title_states(title_key);
CREATE INDEX movie_works_title_key ON movie_works(('movie:' || identity_key));
CREATE INDEX tv_series_title_key ON tv_series(('series:' || identity_key));

CREATE VIEW title_item_keys AS
SELECT m.item_id, m.movie_id AS title_id, 'movie:' || w.identity_key AS title_key
FROM movie_items m
JOIN movie_works w ON w.id = m.movie_id
WHERE m.edition_id IS NOT NULL
UNION ALL
SELECT m.item_id, m.episode_id, 'episode:' || s.identity_key || ':' || coalesce(n.number || 'x' || e.number, 'a' || e.absolute_number)
FROM tv_episode_items m
JOIN tv_episodes e ON e.id = m.episode_id
JOIN tv_series s ON s.id = e.series_id
LEFT JOIN tv_seasons n ON n.id = e.season_id;

CREATE FUNCTION record_title_state(target_profile uuid, target_item uuid) RETURNS void
LANGUAGE sql SET search_path FROM CURRENT AS $$
    INSERT INTO title_states(profile_id, title_key, watched, favorite, updated_at)
    SELECT target_profile, k.title_key,
        EXISTS(SELECT 1 FROM title_item_keys o JOIN progress p ON p.item_id = o.item_id AND p.profile_id = target_profile WHERE o.title_id = k.title_id AND p.watched),
        EXISTS(SELECT 1 FROM title_item_keys o JOIN favorites f ON f.item_id = o.item_id AND f.profile_id = target_profile WHERE o.title_id = k.title_id),
        now()
    FROM title_item_keys k
    WHERE k.item_id = target_item
    ON CONFLICT (profile_id, title_key) DO UPDATE
    SET watched = excluded.watched, favorite = excluded.favorite, updated_at = excluded.updated_at
    WHERE (title_states.watched, title_states.favorite) IS DISTINCT FROM (excluded.watched, excluded.favorite);
$$;

CREATE FUNCTION apply_title_states(target_item uuid) RETURNS void
LANGUAGE sql SET search_path FROM CURRENT AS $$
    WITH states AS (
        SELECT DISTINCT s.profile_id, s.watched, s.favorite
        FROM title_item_keys k
        JOIN title_states s ON s.title_key = k.title_key
        WHERE k.item_id = target_item AND (s.watched OR s.favorite)
    ), watched AS (
        INSERT INTO progress(profile_id, item_id, watched)
        SELECT profile_id, target_item, true FROM states WHERE watched
        ON CONFLICT (profile_id, item_id) DO UPDATE
        SET watched = true, position = 0, revision = progress.revision + 1, updated_at = now()
        WHERE NOT progress.watched
    )
    INSERT INTO favorites(profile_id, item_id)
    SELECT profile_id, target_item FROM states WHERE favorite
    ON CONFLICT DO NOTHING;
$$;

CREATE FUNCTION progress_title_state() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM record_title_state(NEW.profile_id, NEW.item_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER progress_title_state_inserted AFTER INSERT ON progress
FOR EACH ROW WHEN (NEW.watched) EXECUTE FUNCTION progress_title_state();
CREATE TRIGGER progress_title_state_updated AFTER UPDATE OF watched ON progress
FOR EACH ROW WHEN (OLD.watched IS DISTINCT FROM NEW.watched) EXECUTE FUNCTION progress_title_state();

CREATE FUNCTION favorite_title_state() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    changed favorites%ROWTYPE := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    IF EXISTS(SELECT 1 FROM items WHERE id = changed.item_id) AND EXISTS(SELECT 1 FROM profiles WHERE id = changed.profile_id) THEN
        PERFORM record_title_state(changed.profile_id, changed.item_id);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER favorite_title_state AFTER INSERT OR DELETE ON favorites
FOR EACH ROW EXECUTE FUNCTION favorite_title_state();

CREATE FUNCTION linked_title_state() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM apply_title_states(NEW.item_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER movie_item_title_state AFTER INSERT OR UPDATE OF movie_id, edition_id ON movie_items
FOR EACH ROW WHEN (NEW.edition_id IS NOT NULL) EXECUTE FUNCTION linked_title_state();
CREATE TRIGGER episode_item_title_state AFTER INSERT ON tv_episode_items
FOR EACH ROW EXECUTE FUNCTION linked_title_state();

INSERT INTO title_states(profile_id, title_key, watched, favorite)
SELECT states.profile_id, k.title_key, bool_or(states.watched), bool_or(states.favorite)
FROM (
    SELECT profile_id, item_id, true AS watched, false AS favorite FROM progress WHERE watched
    UNION ALL
    SELECT profile_id, item_id, false, true FROM favorites
) states
JOIN title_item_keys k ON k.item_id = states.item_id
GROUP BY states.profile_id, k.title_key;

CREATE FUNCTION saved_title_key(movie uuid, series uuid) RETURNS text
LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
    SELECT coalesce(
        (SELECT 'movie:' || identity_key FROM movie_works WHERE id = movie),
        (SELECT 'series:' || identity_key FROM tv_series WHERE id = series)
    );
$$;

ALTER TABLE watchlist ADD COLUMN title_key text;
UPDATE watchlist SET title_key = saved_title_key(movie_id, series_id);
DELETE FROM watchlist a USING watchlist b
WHERE a.profile_id = b.profile_id AND a.title_key = b.title_key AND (a.created_at, a.id) > (b.created_at, b.id);
ALTER TABLE watchlist
    ALTER COLUMN title_key SET NOT NULL,
    ALTER COLUMN library_id DROP NOT NULL,
    DROP CONSTRAINT watchlist_target,
    DROP CONSTRAINT watchlist_library_id_fkey,
    DROP CONSTRAINT watchlist_movie_library,
    DROP CONSTRAINT watchlist_series_id_library_id_fkey,
    ADD CONSTRAINT watchlist_target CHECK (num_nonnulls(series_id, movie_id) <= 1),
    ADD CONSTRAINT watchlist_library FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE SET NULL,
    ADD CONSTRAINT watchlist_movie FOREIGN KEY (movie_id) REFERENCES movie_works(id) ON DELETE SET NULL,
    ADD CONSTRAINT watchlist_movie_library FOREIGN KEY (movie_id, library_id) REFERENCES movie_works(id, library_id) ON DELETE SET NULL (movie_id),
    ADD CONSTRAINT watchlist_series FOREIGN KEY (series_id) REFERENCES tv_series(id) ON DELETE SET NULL,
    ADD CONSTRAINT watchlist_series_library FOREIGN KEY (series_id, library_id) REFERENCES tv_series(id, library_id) ON DELETE SET NULL (series_id);
CREATE UNIQUE INDEX watchlist_profile_title ON watchlist(profile_id, title_key);
CREATE INDEX watchlist_detached ON watchlist(title_key) WHERE movie_id IS NULL AND series_id IS NULL;

ALTER TABLE collections
    ALTER COLUMN library_id DROP NOT NULL,
    DROP CONSTRAINT collections_library_id_fkey,
    ADD CONSTRAINT collections_library FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE SET NULL;

ALTER TABLE collection_entries ADD COLUMN title_key text;
UPDATE collection_entries SET title_key = saved_title_key(movie_id, series_id) WHERE movie_id IS NOT NULL OR series_id IS NOT NULL;
ALTER TABLE collection_entries
    ALTER COLUMN library_id DROP NOT NULL,
    DROP CONSTRAINT collection_entry_target,
    DROP CONSTRAINT collection_entries_collection_id_library_id_fkey,
    DROP CONSTRAINT collection_entries_item_id_library_id_fkey,
    DROP CONSTRAINT collection_entries_release_id_library_id_fkey,
    DROP CONSTRAINT collection_entries_series_id_library_id_fkey,
    DROP CONSTRAINT collection_entry_movie_library,
    ADD CONSTRAINT collection_entry_target CHECK (
        num_nonnulls(item_id, series_id, release_id, movie_id) = 1
        OR (num_nonnulls(item_id, series_id, release_id, movie_id) = 0 AND title_key IS NOT NULL)
    ),
    ADD CONSTRAINT collection_entry_collection FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
    ADD CONSTRAINT collection_entry_collection_library FOREIGN KEY (collection_id, library_id) REFERENCES collections(id, library_id) ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT collection_entry_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
    ADD CONSTRAINT collection_entry_item_library FOREIGN KEY (item_id, library_id) REFERENCES items(id, library_id) ON DELETE CASCADE,
    ADD CONSTRAINT collection_entry_release FOREIGN KEY (release_id) REFERENCES music_releases(id) ON DELETE CASCADE,
    ADD CONSTRAINT collection_entry_release_library FOREIGN KEY (release_id, library_id) REFERENCES music_releases(id, library_id) ON DELETE CASCADE,
    ADD CONSTRAINT collection_entry_series FOREIGN KEY (series_id) REFERENCES tv_series(id) ON DELETE SET NULL,
    ADD CONSTRAINT collection_entry_series_library FOREIGN KEY (series_id, library_id) REFERENCES tv_series(id, library_id) ON DELETE SET NULL (series_id),
    ADD CONSTRAINT collection_entry_movie FOREIGN KEY (movie_id) REFERENCES movie_works(id) ON DELETE SET NULL,
    ADD CONSTRAINT collection_entry_movie_library FOREIGN KEY (movie_id, library_id) REFERENCES movie_works(id, library_id) ON DELETE SET NULL (movie_id);
CREATE UNIQUE INDEX collection_entry_title ON collection_entries(collection_id, title_key) WHERE title_key IS NOT NULL;
CREATE INDEX collection_entry_detached ON collection_entries(title_key) WHERE num_nonnulls(item_id, series_id, release_id, movie_id) = 0;

CREATE FUNCTION saved_title_key_filled() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    IF NEW.movie_id IS NOT NULL OR NEW.series_id IS NOT NULL THEN
        NEW.title_key := saved_title_key(NEW.movie_id, NEW.series_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER watchlist_title_key BEFORE INSERT ON watchlist
FOR EACH ROW EXECUTE FUNCTION saved_title_key_filled();
CREATE TRIGGER collection_entry_title_key BEFORE INSERT ON collection_entries
FOR EACH ROW EXECUTE FUNCTION saved_title_key_filled();

CREATE VIEW saved_title_targets AS
SELECT 'movie:' || identity_key AS title_key, id AS movie_id, NULL::uuid AS series_id, library_id FROM movie_works
UNION ALL
SELECT 'series:' || identity_key, NULL, id, library_id FROM tv_series;

CREATE FUNCTION attach_saved_titles() RETURNS void
LANGUAGE sql SET search_path FROM CURRENT AS $$
    UPDATE watchlist w
    SET movie_id = t.movie_id, series_id = t.series_id, library_id = t.library_id
    FROM (
        SELECT DISTINCT ON (t.title_key) t.*
        FROM saved_title_targets t
        WHERE t.title_key IN (SELECT title_key FROM watchlist WHERE movie_id IS NULL AND series_id IS NULL)
        ORDER BY t.title_key, t.library_id
    ) t
    WHERE w.movie_id IS NULL AND w.series_id IS NULL AND w.title_key = t.title_key;

    UPDATE collections c
    SET library_id = adopted.library_id
    FROM (
        SELECT DISTINCT ON (e.collection_id) e.collection_id, t.library_id
        FROM collection_entries e
        JOIN collections owner ON owner.id = e.collection_id AND owner.library_id IS NULL
        JOIN saved_title_targets t ON t.title_key = e.title_key
        WHERE num_nonnulls(e.item_id, e.series_id, e.release_id, e.movie_id) = 0
        GROUP BY e.collection_id, t.library_id
        ORDER BY e.collection_id, count(*) DESC, t.library_id
    ) adopted
    WHERE c.id = adopted.collection_id;

    UPDATE collection_entries e
    SET movie_id = t.movie_id, series_id = t.series_id, library_id = t.library_id
    FROM collections c, saved_title_targets t
    WHERE c.id = e.collection_id
        AND t.library_id = c.library_id
        AND t.title_key = e.title_key
        AND num_nonnulls(e.item_id, e.series_id, e.release_id, e.movie_id) = 0;
$$;

CREATE FUNCTION saved_titles_attached() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    IF EXISTS(SELECT 1 FROM watchlist WHERE movie_id IS NULL AND series_id IS NULL)
        OR EXISTS(SELECT 1 FROM collection_entries WHERE num_nonnulls(item_id, series_id, release_id, movie_id) = 0) THEN
        PERFORM attach_saved_titles();
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER movie_works_saved_titles AFTER INSERT OR UPDATE OF identity_key ON movie_works
FOR EACH STATEMENT EXECUTE FUNCTION saved_titles_attached();
CREATE TRIGGER tv_series_saved_titles AFTER INSERT OR UPDATE OF identity_key ON tv_series
FOR EACH STATEMENT EXECUTE FUNCTION saved_titles_attached();
CREATE TRIGGER libraries_saved_titles AFTER DELETE ON libraries
FOR EACH STATEMENT EXECUTE FUNCTION saved_titles_attached();

ALTER TABLE media_files ADD COLUMN missing_since timestamptz;
UPDATE media_files SET missing_since = now() WHERE NOT available;

CREATE FUNCTION media_file_missing_since() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    NEW.missing_since := CASE
        WHEN NEW.available THEN NULL
        WHEN TG_OP = 'UPDATE' AND NOT OLD.available THEN OLD.missing_since
        ELSE now()
    END;
    RETURN NEW;
END;
$$;

CREATE TRIGGER media_file_missing_since BEFORE INSERT OR UPDATE OF available ON media_files
FOR EACH ROW EXECUTE FUNCTION media_file_missing_since();
