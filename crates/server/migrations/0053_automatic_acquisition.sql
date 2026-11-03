ALTER TABLE request_search_monitors
    ADD COLUMN automatic_downloader_id uuid REFERENCES integrations(id),
    ADD COLUMN automatic_library_id uuid REFERENCES libraries(id),
    ADD COLUMN automatic_category text CHECK(automatic_category IS NULL OR octet_length(automatic_category)<=128),
    ADD CONSTRAINT monitor_automatic_target CHECK(
        (automatic_downloader_id IS NULL AND automatic_library_id IS NULL AND automatic_category IS NULL) OR
        (automatic_downloader_id IS NOT NULL AND automatic_library_id IS NOT NULL AND automatic_category IS NOT NULL)
    );

CREATE TABLE automatic_acquisitions (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES requests(id),
    generation uuid NOT NULL,
    profile_id uuid NOT NULL REFERENCES profiles(id),
    indexer_id uuid NOT NULL REFERENCES integrations(id),
    release_id uuid NOT NULL REFERENCES release_candidates(id),
    guid_hash text NOT NULL CHECK(guid_hash ~ '^[a-f0-9]{64}$'),
    downloader_id uuid NOT NULL REFERENCES integrations(id),
    downloader_signature text NOT NULL CHECK(downloader_signature ~ '^[a-f0-9]{64}$'),
    library_id uuid NOT NULL REFERENCES libraries(id),
    category text NOT NULL CHECK(octet_length(category)<=128),
    state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','staged','dispatched','cancelled','failed')),
    acquisition_id uuid REFERENCES acquisitions(id),
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(request_id,generation,release_id)
);
CREATE UNIQUE INDEX automatic_acquisitions_active ON automatic_acquisitions(request_id)
    WHERE state IN ('queued','staged');
CREATE UNIQUE INDEX automatic_acquisitions_dispatched ON automatic_acquisitions(request_id,indexer_id,downloader_id,guid_hash)
    WHERE state='dispatched';
CREATE INDEX automatic_acquisitions_request ON automatic_acquisitions(request_id,created_at DESC);
CREATE INDEX automatic_acquisitions_acquisition ON automatic_acquisitions(acquisition_id);

ALTER TABLE download_submissions ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE download_submissions ADD COLUMN automatic_id uuid REFERENCES automatic_acquisitions(id);
ALTER TABLE download_submissions ADD CONSTRAINT download_submission_authority
    CHECK((session_id IS NULL)<>(automatic_id IS NULL));

UPDATE release_candidates SET assessment=jsonb_set(assessment,'{review_required}','true'::jsonb);
