CREATE TABLE tv_episode_metadata (
    episode_id uuid NOT NULL,
    item_id uuid NOT NULL,
    library_id uuid NOT NULL,
    source text NOT NULL CHECK(source IN ('file','provider','tags','nfo','user')),
    metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
    search_text text GENERATED ALWAYS AS (coalesce(metadata->>'title','') || ' ' || coalesce((metadata->'aliases')::text,'')) STORED,
    PRIMARY KEY(episode_id,item_id),
    FOREIGN KEY(episode_id,item_id) REFERENCES tv_episode_items(episode_id,item_id) ON DELETE CASCADE,
    FOREIGN KEY(episode_id,library_id) REFERENCES tv_episodes(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(item_id,library_id) REFERENCES items(id,library_id) ON DELETE CASCADE
);
CREATE INDEX tv_episode_metadata_item ON tv_episode_metadata(item_id);
CREATE INDEX tv_episode_metadata_search ON tv_episode_metadata USING gin(to_tsvector('simple',search_text));
CREATE INDEX tv_episode_metadata_search_trgm ON tv_episode_metadata USING gin(search_text gin_trgm_ops);

ALTER TABLE import_journal DROP CONSTRAINT import_journal_asset_kind_check;
ALTER TABLE import_journal ADD CONSTRAINT import_journal_asset_kind_check
    CHECK(asset_kind IN ('media','subtitle','metadata'));
ALTER TABLE import_journal DROP CONSTRAINT import_asset_parent;
ALTER TABLE import_journal ADD CONSTRAINT import_asset_parent
    CHECK((asset_kind='media' AND media_import_id IS NULL) OR
          (asset_kind IN ('subtitle','metadata') AND media_import_id IS NOT NULL AND fingerprint IS NOT NULL));
ALTER TABLE import_journal RENAME CONSTRAINT import_subtitle_parent TO import_media_parent;

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'scan',jsonb_build_object('library_id',id),'scan:' || id
FROM libraries WHERE kind IN ('series','anime')
ON CONFLICT(idempotency_key) DO UPDATE SET
    state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,
    attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,
    available_at=now(),
    reschedule_requested=jobs.state='running';
