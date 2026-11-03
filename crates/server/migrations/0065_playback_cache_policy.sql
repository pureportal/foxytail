CREATE TABLE playback_cache_policy (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    max_bytes bigint NOT NULL CHECK (max_bytes BETWEEN 1048576 AND 10995116277760),
    min_free_bytes bigint NOT NULL CHECK (min_free_bytes BETWEEN 0 AND 10995116277760),
    retention_seconds bigint NOT NULL CHECK (retention_seconds BETWEEN 60 AND 2592000),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0)
);
