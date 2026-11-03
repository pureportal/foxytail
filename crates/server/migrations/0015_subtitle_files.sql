CREATE TABLE media_subtitles (
    id uuid PRIMARY KEY,
    file_id uuid NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    path text NOT NULL,
    size bigint NOT NULL CHECK(size > 0 AND size <= 8388608),
    modified_at bigint NOT NULL,
    fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
    codec text NOT NULL CHECK(codec IN ('subrip','webvtt','ass','ssa')),
    metadata jsonb NOT NULL,
    available boolean NOT NULL DEFAULT true,
    UNIQUE(file_id,path),
    UNIQUE(file_id,id)
);
ALTER TABLE playback_sessions ADD COLUMN subtitle_file_id uuid;
ALTER TABLE playback_sessions ADD COLUMN subtitle_fingerprint text;
ALTER TABLE playback_sessions ADD CONSTRAINT playback_subtitle_file
    FOREIGN KEY(file_id,subtitle_file_id) REFERENCES media_subtitles(file_id,id);
ALTER TABLE playback_sessions ADD CONSTRAINT playback_subtitle_manifest
    CHECK((subtitle_file_id IS NULL) = (subtitle_fingerprint IS NULL));
UPDATE playback_sessions SET plan=plan || '{"subtitle_file_id":null,"subtitle_offset_ms":0}'::jsonb;
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'scan',jsonb_build_object('library_id',id),'scan:' || id::text FROM libraries
ON CONFLICT(idempotency_key) DO UPDATE SET
    state=CASE WHEN jobs.state='running' THEN jobs.state ELSE 'queued' END,
    attempts=CASE WHEN jobs.state='running' THEN jobs.attempts ELSE 0 END,
    available_at=now(),
    reschedule_requested=jobs.state='running';
