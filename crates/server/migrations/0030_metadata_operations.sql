ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh'));
ALTER TABLE provider_operations ADD COLUMN item_id uuid REFERENCES items(id) ON DELETE CASCADE;
ALTER TABLE provider_operations ADD COLUMN source_fingerprint text;
ALTER TABLE provider_operations ADD COLUMN configuration_signature text
    CHECK(configuration_signature IS NULL OR configuration_signature ~ '^[a-f0-9]{64}$');
ALTER TABLE provider_operations ADD COLUMN execution_id uuid;
UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL
    WHERE state IN ('queued','running');
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_target
    CHECK((operation='refresh')=(item_id IS NOT NULL));
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_source
    CHECK(operation='refresh' OR source_fingerprint IS NULL);
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_active_configuration
    CHECK(state NOT IN ('queued','running') OR configuration_signature IS NOT NULL);
CREATE INDEX provider_operations_item ON provider_operations(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX provider_operations_owner ON provider_operations(session_id,profile_id,expires_at);
CREATE INDEX provider_operations_active ON provider_operations(id) WHERE state IN ('queued','running');
