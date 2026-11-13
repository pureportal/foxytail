ALTER TABLE downloader_settings
    ADD COLUMN public_address text CHECK (length(public_address) <= 64);
