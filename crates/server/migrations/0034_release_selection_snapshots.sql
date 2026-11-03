ALTER TABLE release_searches ADD COLUMN configuration_signature text
    CHECK(configuration_signature IS NULL OR configuration_signature ~ '^[a-f0-9]{64}$');
ALTER TABLE release_searches ADD COLUMN request_fingerprint text
    CHECK(request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE release_searches ADD CONSTRAINT release_search_snapshot
    CHECK((configuration_signature IS NULL)=(request_fingerprint IS NULL));
