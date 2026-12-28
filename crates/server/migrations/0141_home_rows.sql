CREATE TABLE home_rows (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position>=0),
    kind text NOT NULL CHECK (kind IN ('continue_watching','reading','new_episodes','watchlist','movies','series','music','books','collection')),
    collection_id uuid REFERENCES collections(id) ON DELETE CASCADE,
    hidden boolean NOT NULL,
    PRIMARY KEY (profile_id,position),
    UNIQUE NULLS NOT DISTINCT (profile_id,kind,collection_id),
    CHECK ((kind='collection')=(collection_id IS NOT NULL))
);
CREATE INDEX home_rows_collection ON home_rows(collection_id) WHERE collection_id IS NOT NULL;
