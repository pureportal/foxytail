CREATE TABLE artwork_selections (
    item_id uuid REFERENCES items(id) ON DELETE CASCADE,
    movie_id uuid REFERENCES movie_works(id) ON DELETE CASCADE,
    series_id uuid REFERENCES tv_series(id) ON DELETE CASCADE,
    release_id uuid REFERENCES music_releases(id) ON DELETE CASCADE,
    artist_id uuid REFERENCES music_artists(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    mode text NOT NULL CHECK(mode IN ('local','provider','none')),
    generation uuid NOT NULL,
    integration_id uuid REFERENCES integrations(id) ON DELETE SET NULL,
    reference jsonb,
    configuration_signature text,
    scan_job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
    CHECK(num_nonnulls(item_id,movie_id,series_id,release_id,artist_id)=1),
    target_kind text GENERATED ALWAYS AS (
        CASE WHEN item_id IS NOT NULL THEN 'item'
             WHEN movie_id IS NOT NULL THEN 'movie'
             WHEN series_id IS NOT NULL THEN 'series'
             WHEN release_id IS NOT NULL THEN 'release'
             ELSE 'artist' END
    ) STORED,
    target_id uuid GENERATED ALWAYS AS (coalesce(item_id,movie_id,series_id,release_id,artist_id)) STORED,
    PRIMARY KEY(target_kind,target_id)
);
CREATE INDEX artwork_selections_library ON artwork_selections(library_id);
ALTER TABLE artwork_links ADD COLUMN credit jsonb CHECK(credit IS NULL OR jsonb_typeof(credit)='object');
ALTER TABLE provider_operations ADD COLUMN artwork_kind text;
ALTER TABLE provider_operations ADD COLUMN artwork_id uuid;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_artwork_target
    FOREIGN KEY(artwork_kind,artwork_id) REFERENCES artwork_selections(target_kind,target_id) ON DELETE CASCADE;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_artwork
    CHECK((operation='artwork')=(artwork_kind IS NOT NULL AND artwork_id IS NOT NULL)
        AND (artwork_kind IS NULL)=(artwork_id IS NULL)
        AND (operation<>'artwork' OR source_fingerprint IS NOT NULL));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh','test','capabilities','release_search','release_submit','artwork'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_source
    CHECK(operation IN ('refresh','release_search','release_submit','artwork') OR source_fingerprint IS NULL);
CREATE INDEX provider_operations_artwork ON provider_operations(artwork_kind,artwork_id)
    WHERE artwork_id IS NOT NULL;

CREATE FUNCTION artwork_remove_remote_on_protect() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    UPDATE artwork_selections SET
        mode=CASE WHEN mode='provider' THEN 'local' ELSE mode END,
        generation=gen_random_uuid(),integration_id=NULL,reference=NULL,configuration_signature=NULL
        WHERE library_id=NEW.id;
    DELETE FROM artwork_links WHERE library_id=NEW.id AND credit IS NOT NULL;
    RETURN NULL;
END;
$$;
CREATE TRIGGER artwork_remove_remote_on_protect
AFTER UPDATE OF protected ON libraries
FOR EACH ROW WHEN (NEW.protected AND NOT OLD.protected)
EXECUTE FUNCTION artwork_remove_remote_on_protect();
