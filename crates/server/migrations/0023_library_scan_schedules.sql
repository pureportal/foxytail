ALTER TABLE libraries
    ADD COLUMN scan_interval_seconds integer,
    ADD COLUMN next_scan_at timestamptz,
    ADD COLUMN scan_schedule_revision bigint NOT NULL DEFAULT 0 CHECK (scan_schedule_revision >= 0),
    ADD CONSTRAINT library_scan_schedule CHECK (
        (scan_interval_seconds IS NULL AND next_scan_at IS NULL) OR
        (scan_interval_seconds IS NOT NULL AND scan_interval_seconds BETWEEN 300 AND 2592000 AND scan_interval_seconds % 60 = 0 AND next_scan_at IS NOT NULL)
    );

CREATE INDEX libraries_scan_due ON libraries(next_scan_at, id) WHERE scan_interval_seconds IS NOT NULL;
