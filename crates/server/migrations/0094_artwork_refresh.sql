ALTER TABLE artwork_links ADD COLUMN refreshed_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE artwork_links ADD COLUMN refresh_attempted_at timestamptz;
CREATE INDEX artwork_links_refresh ON artwork_links(library_id, refreshed_at);

CREATE TABLE artwork_refresh_policy (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    interval_days integer NOT NULL CHECK (interval_days BETWEEN 0 AND 365),
    revision bigint NOT NULL DEFAULT 1
);

INSERT INTO jobs(id, kind, payload, idempotency_key, available_at)
VALUES (gen_random_uuid(), 'artwork_refresh', '{}', 'artwork-refresh', now() + interval '1 hour')
ON CONFLICT (idempotency_key) DO NOTHING;
