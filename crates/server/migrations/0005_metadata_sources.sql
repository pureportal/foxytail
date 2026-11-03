ALTER TABLE items ADD COLUMN metadata_provenance jsonb NOT NULL DEFAULT '{}';
CREATE TABLE metadata_sources (
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    source text NOT NULL,
    payload jsonb NOT NULL,
    fingerprint text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(item_id,source)
);
CREATE TABLE metadata_history (
    id bigserial PRIMARY KEY,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    previous jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX metadata_history_item ON metadata_history(item_id,id DESC);
