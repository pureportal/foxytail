ALTER TABLE music_artists ADD COLUMN source_fields jsonb;
ALTER TABLE music_artists ADD COLUMN overrides jsonb NOT NULL DEFAULT '{}';
ALTER TABLE music_artists ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0);
UPDATE music_artists SET source_fields=jsonb_build_object('name',name);
ALTER TABLE music_artists ALTER COLUMN source_fields SET NOT NULL;
ALTER TABLE music_artists ADD CHECK(jsonb_typeof(source_fields)='object' AND jsonb_typeof(overrides)='object');

ALTER TABLE music_releases ADD COLUMN source_fields jsonb;
ALTER TABLE music_releases ADD COLUMN overrides jsonb NOT NULL DEFAULT '{}';
ALTER TABLE music_releases ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0);
UPDATE music_releases SET source_fields=jsonb_build_object('title',title,'edition',edition,'catalog_number',catalog_number,'label',label,'year',year);
ALTER TABLE music_releases ALTER COLUMN source_fields SET NOT NULL;
ALTER TABLE music_releases ADD CHECK(jsonb_typeof(source_fields)='object' AND jsonb_typeof(overrides)='object');

CREATE FUNCTION music_entity_projection() RETURNS trigger LANGUAGE plpgsql AS $$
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
    END IF;
    IF TG_OP='UPDATE' THEN
        NEW.revision := OLD.revision + CASE WHEN NEW.source_fields IS DISTINCT FROM OLD.source_fields OR NEW.overrides IS DISTINCT FROM OLD.overrides THEN 1 ELSE 0 END;
    ELSE
        NEW.revision := 0;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER music_artist_projection BEFORE INSERT OR UPDATE OF source_fields,overrides ON music_artists FOR EACH ROW EXECUTE FUNCTION music_entity_projection();
CREATE TRIGGER music_release_projection BEFORE INSERT OR UPDATE OF source_fields,overrides ON music_releases FOR EACH ROW EXECUTE FUNCTION music_entity_projection();

CREATE TABLE music_entity_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    artist_id uuid,
    release_id uuid,
    actor_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
    previous jsonb NOT NULL CHECK(jsonb_typeof(previous)='object'),
    next jsonb NOT NULL CHECK(jsonb_typeof(next)='object'),
    source_fields jsonb NOT NULL CHECK(jsonb_typeof(source_fields)='object'),
    revision bigint NOT NULL CHECK(revision > 0),
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK((artist_id IS NULL) <> (release_id IS NULL)),
    FOREIGN KEY(artist_id,library_id) REFERENCES music_artists(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(release_id,library_id) REFERENCES music_releases(id,library_id) ON DELETE CASCADE
);
CREATE INDEX music_artist_history ON music_entity_history(artist_id,id DESC) WHERE artist_id IS NOT NULL;
CREATE INDEX music_release_history ON music_entity_history(release_id,id DESC) WHERE release_id IS NOT NULL;

CREATE TABLE music_artist_sources (
    artist_id uuid NOT NULL REFERENCES music_artists(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES music_tracks(item_id) ON DELETE CASCADE,
    fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='object'),
    explicit_name boolean NOT NULL,
    PRIMARY KEY(artist_id,item_id)
);
CREATE INDEX music_artist_source_priority ON music_artist_sources(artist_id,explicit_name DESC,item_id);
CREATE INDEX music_artist_source_item ON music_artist_sources(item_id);
CREATE TABLE music_release_sources (
    item_id uuid PRIMARY KEY REFERENCES music_tracks(item_id) ON DELETE CASCADE,
    release_id uuid NOT NULL REFERENCES music_releases(id) ON DELETE CASCADE,
    fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='object')
);
CREATE INDEX music_release_source_priority ON music_release_sources(release_id,item_id);
INSERT INTO music_artist_sources(artist_id,item_id,fields,explicit_name)
SELECT DISTINCT c.artist_id,c.item_id,a.source_fields,false FROM music_credits c JOIN music_artists a ON a.id=c.artist_id;
INSERT INTO music_release_sources(item_id,release_id,fields)
SELECT t.item_id,t.release_id,r.source_fields FROM music_tracks t JOIN music_releases r ON r.id=t.release_id;
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'music_index',jsonb_build_object('library_id',id),'music-index:' || id::text FROM libraries WHERE kind='music' AND NOT protected
ON CONFLICT(idempotency_key) DO UPDATE SET state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,available_at=now(),reschedule_requested=jobs.state='running';
