ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh','test','capabilities'));
DELETE FROM indexer_capabilities;
ALTER TABLE indexer_capabilities ADD COLUMN configuration_signature text NOT NULL
    CHECK(configuration_signature ~ '^[a-f0-9]{64}$');
