ALTER TABLE movie_metadata_links ALTER COLUMN imdb_id DROP NOT NULL;
ALTER TABLE movie_metadata_links ADD COLUMN tmdb_id text CHECK (tmdb_id ~ '^[1-9][0-9]{0,9}$');
ALTER TABLE movie_metadata_links ADD CONSTRAINT movie_metadata_links_has_id CHECK (tmdb_id IS NOT NULL OR imdb_id IS NOT NULL);
UPDATE movie_works w SET external_ids=w.external_ids || jsonb_build_object('imdb:movie',jsonb_build_object('entity','movie','id',m.imdb_id))
FROM movie_metadata_links m WHERE m.movie_id=w.id;

CREATE TABLE title_match_attempts (
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    title_id uuid NOT NULL,
    fingerprint text NOT NULL,
    checked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity,title_id)
);

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'title_details',jsonb_build_object('library_id',id),'title-details:' || id
FROM libraries WHERE NOT protected
ON CONFLICT(idempotency_key) DO UPDATE SET state=CASE WHEN jobs.state='running' THEN jobs.state ELSE 'queued' END,attempts=0,available_at=now(),reschedule_requested=jobs.state='running';
