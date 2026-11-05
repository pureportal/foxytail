CREATE TABLE title_imdb_ids (
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    tmdb_id text NOT NULL CHECK (tmdb_id ~ '^[1-9][0-9]{0,9}$'),
    imdb_id text CHECK (imdb_id ~ '^tt[0-9]{7,10}$'),
    fetched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity,tmdb_id)
);
CREATE TABLE title_ratings (
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    imdb_id text NOT NULL CHECK (imdb_id ~ '^tt[0-9]{7,10}$'),
    ratings jsonb NOT NULL CHECK (jsonb_typeof(ratings) = 'array'),
    fetched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity,imdb_id)
);
CREATE TABLE movie_metadata_links (
    movie_id uuid PRIMARY KEY REFERENCES movie_works(id) ON DELETE CASCADE,
    imdb_id text NOT NULL CHECK (imdb_id ~ '^tt[0-9]{7,10}$')
);
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'title_details',jsonb_build_object('library_id',id),'title-details:' || id
FROM libraries WHERE NOT protected
ON CONFLICT(idempotency_key) DO UPDATE SET state=CASE WHEN jobs.state='running' THEN jobs.state ELSE 'queued' END, attempts=0, available_at=now(),reschedule_requested=jobs.state='running';
