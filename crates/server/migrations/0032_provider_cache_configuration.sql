DELETE FROM provider_cache;
DELETE FROM provider_search_cache;
DELETE FROM provider_scope_cache;
ALTER TABLE provider_cache ADD COLUMN configuration_signature text NOT NULL
    CHECK(configuration_signature ~ '^[a-f0-9]{64}$');
ALTER TABLE provider_search_cache ADD COLUMN configuration_signature text NOT NULL
    CHECK(configuration_signature ~ '^[a-f0-9]{64}$');
ALTER TABLE provider_scope_cache ADD COLUMN configuration_signature text NOT NULL
    CHECK(configuration_signature ~ '^[a-f0-9]{64}$');
