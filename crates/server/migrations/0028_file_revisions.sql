ALTER TABLE media_files DROP COLUMN modified_at;
ALTER TABLE media_files ADD COLUMN file_revision text;
UPDATE media_files SET available=false;
ALTER TABLE media_files ADD CONSTRAINT media_file_revision CHECK(file_revision IS NULL OR file_revision ~ '^[a-f0-9]{64}$');
ALTER TABLE media_files ADD CONSTRAINT available_media_revision CHECK(NOT available OR file_revision IS NOT NULL);
ALTER TABLE media_subtitles DROP COLUMN modified_at;
ALTER TABLE media_subtitles ADD COLUMN file_revision text;
UPDATE media_subtitles SET available=false;
ALTER TABLE media_subtitles ADD CONSTRAINT subtitle_file_revision CHECK(file_revision IS NULL OR file_revision ~ '^[a-f0-9]{64}$');
ALTER TABLE media_subtitles ADD CONSTRAINT available_subtitle_revision CHECK(NOT available OR file_revision IS NOT NULL);
UPDATE playback_sessions SET cancelled=true WHERE NOT cancelled;
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'scan',jsonb_build_object('library_id',id),'scan:' || id::text FROM libraries
ON CONFLICT(idempotency_key) DO UPDATE SET
    state=CASE WHEN jobs.state='running' THEN jobs.state ELSE 'queued' END,
    attempts=CASE WHEN jobs.state='running' THEN jobs.attempts ELSE 0 END,
    available_at=now(),
    reschedule_requested=jobs.state='running';
