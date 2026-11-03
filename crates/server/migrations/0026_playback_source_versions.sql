ALTER TABLE playback_sessions ADD COLUMN source_fingerprint text;
UPDATE playback_sessions p SET cancelled=true,source_fingerprint=f.fingerprint FROM media_files f WHERE f.id=p.file_id;
ALTER TABLE playback_sessions ALTER COLUMN source_fingerprint SET NOT NULL;
