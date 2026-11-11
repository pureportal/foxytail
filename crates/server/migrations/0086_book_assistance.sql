CREATE TABLE book_assistance (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    book_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    file_id uuid NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    task text NOT NULL CHECK (task IN ('explain','translate','recap','chapter','question')),
    cache_key text NOT NULL,
    input jsonb NOT NULL,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed')),
    answer text CHECK (length(answer) <= 20000),
    provider text,
    model text,
    error_code text,
    owner uuid,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
CREATE INDEX book_assistance_queue ON book_assistance(created_at, id) WHERE state IN ('queued','running');
CREATE INDEX book_assistance_cache ON book_assistance(cache_key, finished_at DESC) WHERE state='done';
CREATE INDEX book_assistance_profile ON book_assistance(profile_id, created_at DESC);
