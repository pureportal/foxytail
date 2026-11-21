CREATE INDEX artwork_links_backdrop ON artwork_links(library_id, backdrop_fingerprint) WHERE backdrop_fingerprint IS NOT NULL;
