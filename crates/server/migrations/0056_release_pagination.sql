ALTER TABLE release_candidates ADD COLUMN ordinal bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE release_candidates ADD COLUMN inserted_xid xid8 NOT NULL DEFAULT pg_current_xact_id();
CREATE INDEX release_candidates_ordinal ON release_candidates(ordinal);
CREATE INDEX release_candidates_rank ON release_candidates
    (search_id, ((assessment->>'eligible')::boolean) DESC, ((assessment->>'score')::integer) DESC, id DESC)
    INCLUDE (ordinal);
ALTER TABLE release_searches ADD COLUMN page_size integer NOT NULL DEFAULT 100 CHECK(page_size BETWEEN 1 AND 100);
ALTER TABLE release_searches ADD COLUMN next_offset bigint CHECK(next_offset BETWEEN 1 AND 4294967295);
ALTER TABLE release_searches ADD COLUMN unstable boolean NOT NULL DEFAULT false;
ALTER TABLE request_search_monitors ADD COLUMN active_search_id uuid REFERENCES release_searches(id) ON DELETE SET NULL;
UPDATE provider_operations SET result=jsonb_set(result,'{search,next_offset}','null'::jsonb)
    WHERE result->>'type'='release_search';
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_operation_check;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_operation_check
    CHECK(operation IN ('search','request','fetch','refresh','test','capabilities','release_search','release_search_next','release_submit','artwork'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_request;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request
    CHECK((operation IN ('release_search','release_search_next','release_submit'))=(request_id IS NOT NULL));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_request_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_request_source
    CHECK(operation NOT IN ('release_search','release_search_next','release_submit') OR (source_fingerprint IS NOT NULL AND source_fingerprint ~ '^[a-f0-9]{64}$'));
ALTER TABLE provider_operations DROP CONSTRAINT provider_operations_source;
ALTER TABLE provider_operations ADD CONSTRAINT provider_operations_source
    CHECK(operation IN ('refresh','release_search','release_search_next','release_submit','artwork') OR source_fingerprint IS NULL);
