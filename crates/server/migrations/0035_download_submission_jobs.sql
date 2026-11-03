CREATE TABLE download_submissions (
    acquisition_id uuid PRIMARY KEY REFERENCES acquisitions(id) ON DELETE CASCADE,
    session_id uuid NOT NULL REFERENCES sessions(id),
    profile_id uuid NOT NULL REFERENCES profiles(id),
    configuration_signature text NOT NULL CHECK(configuration_signature ~ '^[a-f0-9]{64}$'),
    request_fingerprint text NOT NULL CHECK(request_fingerprint ~ '^[a-f0-9]{64}$'),
    indexer_id uuid REFERENCES integrations(id),
    indexer_signature text CHECK(indexer_signature IS NULL OR indexer_signature ~ '^[a-f0-9]{64}$'),
    encrypted_nzb text NOT NULL,
    category text NOT NULL CHECK(octet_length(category)<=128),
    expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
    CHECK((indexer_id IS NULL)=(indexer_signature IS NULL))
);
CREATE INDEX download_submissions_expiry ON download_submissions(expires_at);
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh','test','capabilities','release_search','release_submit'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_request;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request
    CHECK((operation IN ('release_search','release_submit'))=(request_id IS NOT NULL));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_request_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request_source
    CHECK(operation NOT IN ('release_search','release_submit') OR (source_fingerprint IS NOT NULL AND source_fingerprint ~ '^[a-f0-9]{64}$'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_source
    CHECK(operation IN ('refresh','release_search','release_submit') OR source_fingerprint IS NULL);
CREATE UNIQUE INDEX provider_operations_active_release_submission ON provider_operations(request_id)
    WHERE operation='release_submit' AND state IN ('queued','running');
