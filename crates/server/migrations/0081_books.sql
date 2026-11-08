ALTER TABLE library_folders DROP CONSTRAINT library_folders_kind_check;
ALTER TABLE library_folders ADD CONSTRAINT library_folders_kind_check
    CHECK (kind IN ('movie','series','anime','music','adult','book','children','comic','manga'));

CREATE TABLE book_entries (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    category text NOT NULL CHECK (category IN ('book','children','comic','manga')),
    title text NOT NULL,
    sort_title text NOT NULL,
    authors text[] NOT NULL DEFAULT '{}',
    sort_author text NOT NULL DEFAULT '',
    series text,
    volume double precision,
    year integer,
    language text,
    genres text[] NOT NULL DEFAULT '{}',
    added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX book_entries_library ON book_entries(library_id, category);
CREATE INDEX book_entries_title ON book_entries(sort_title, item_id);
CREATE INDEX book_entries_series ON book_entries(lower(series), volume) WHERE series IS NOT NULL;
CREATE INDEX book_entries_authors ON book_entries USING gin(authors);
CREATE INDEX book_entries_search ON book_entries USING gin(title gin_trgm_ops);

CREATE TABLE book_progress (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    locator text NOT NULL CHECK (length(locator) <= 2048),
    fraction double precision NOT NULL CHECK (fraction >= 0 AND fraction <= 1),
    finished boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (profile_id, item_id)
);
CREATE INDEX book_progress_recent ON book_progress(profile_id, updated_at DESC);
