CREATE TABLE catalog_imports (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    provider text NOT NULL,
    entity text NOT NULL,
    external_id text NOT NULL,
    series_id uuid REFERENCES tv_series(id) ON DELETE CASCADE,
    UNIQUE(library_id,provider,entity,external_id)
);
CREATE INDEX catalog_imports_series ON catalog_imports(series_id) WHERE series_id IS NOT NULL;

ALTER TABLE artwork_links ADD COLUMN backdrop_fingerprint text;
ALTER TABLE artwork_links ADD CONSTRAINT artwork_links_backdrop
    FOREIGN KEY(library_id,backdrop_fingerprint) REFERENCES artwork_blobs(library_id,fingerprint);
