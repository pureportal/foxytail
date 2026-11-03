CREATE TABLE artwork_blobs (
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 524288),
    width integer NOT NULL CHECK (width BETWEEN 1 AND 512),
    height integer NOT NULL CHECK (height BETWEEN 1 AND 768),
    ready boolean NOT NULL DEFAULT false,
    PRIMARY KEY (library_id, fingerprint)
);

CREATE TABLE item_artwork (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    library_id uuid NOT NULL,
    fingerprint text NOT NULL,
    source_key text NOT NULL,
    source_revision text NOT NULL,
    FOREIGN KEY (library_id, fingerprint) REFERENCES artwork_blobs(library_id, fingerprint) ON DELETE CASCADE
);

CREATE INDEX item_artwork_source ON item_artwork(library_id, source_key, source_revision);
