ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh','test','capabilities','release_search'));
ALTER TABLE provider_operations ADD COLUMN request_id uuid REFERENCES requests(id) ON DELETE CASCADE;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request
    CHECK((operation='release_search')=(request_id IS NOT NULL));
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request_source
    CHECK(operation<>'release_search' OR (source_fingerprint IS NOT NULL AND source_fingerprint ~ '^[a-f0-9]{64}$'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_source
    CHECK(operation IN ('refresh','release_search') OR source_fingerprint IS NULL);
CREATE INDEX provider_operations_request_target ON provider_operations(request_id) WHERE request_id IS NOT NULL;
