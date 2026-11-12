ALTER TABLE music_releases ADD COLUMN genres text[] NOT NULL DEFAULT '{}' CHECK (cardinality(genres) <= 10);
CREATE INDEX music_releases_genres ON music_releases USING gin(genres);
CREATE INDEX music_releases_labels ON music_releases(lower(label)) WHERE label IS NOT NULL;

CREATE OR REPLACE FUNCTION music_entity_projection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fields jsonb;
BEGIN
    fields := NEW.source_fields || NEW.overrides;
    IF TG_TABLE_NAME='music_artists' THEN
        NEW.name := fields->>'name';
        NEW.sort_name := lower(NEW.name);
    ELSE
        NEW.title := fields->>'title';
        NEW.sort_title := lower(NEW.title);
        NEW.edition := fields->>'edition';
        NEW.catalog_number := fields->>'catalog_number';
        NEW.label := fields->>'label';
        NEW.year := (fields->>'year')::integer;
        NEW.genres := ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(fields->'genres')='array' THEN fields->'genres' ELSE '[]'::jsonb END));
    END IF;
    IF TG_OP='UPDATE' THEN
        NEW.revision := OLD.revision + CASE WHEN NEW.source_fields IS DISTINCT FROM OLD.source_fields OR NEW.overrides IS DISTINCT FROM OLD.overrides THEN 1 ELSE 0 END;
    ELSE
        NEW.revision := 0;
    END IF;
    RETURN NEW;
END;
$$;

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'music_index',jsonb_build_object('library_id',l.id),'music-index:' || l.id::text FROM libraries l WHERE NOT l.protected AND EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.kind='music')
ON CONFLICT(idempotency_key) DO UPDATE SET state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,available_at=now(),reschedule_requested=jobs.state='running';
