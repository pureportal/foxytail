ALTER TABLE import_journal ADD COLUMN asset_kind text NOT NULL DEFAULT 'media'
    CHECK(asset_kind IN ('media','subtitle'));
ALTER TABLE import_journal ADD COLUMN media_import_id uuid;
ALTER TABLE import_journal ADD CONSTRAINT import_library_identity UNIQUE(id,library_id);
ALTER TABLE import_journal ADD CONSTRAINT import_subtitle_parent
    FOREIGN KEY(media_import_id,library_id) REFERENCES import_journal(id,library_id);
ALTER TABLE import_journal ADD CONSTRAINT import_asset_parent
    CHECK((asset_kind='media' AND media_import_id IS NULL) OR
          (asset_kind='subtitle' AND media_import_id IS NOT NULL AND fingerprint IS NOT NULL));
