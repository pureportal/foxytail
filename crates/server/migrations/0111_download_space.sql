ALTER TABLE downloader_settings
    ADD COLUMN space jsonb,
    ADD COLUMN space_checked_at timestamptz;
