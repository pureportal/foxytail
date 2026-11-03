CREATE TABLE playback_artifacts (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    cache_key text NOT NULL UNIQUE CHECK(cache_key ~ '^[a-f0-9]{64}$'),
    engine_signature text NOT NULL CHECK(engine_signature ~ '^[a-f0-9]{64}$'),
    generation uuid NOT NULL,
    state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','building','ready','failed','evicting')),
    budget_bytes bigint NOT NULL CHECK(budget_bytes>0),
    bytes bigint NOT NULL DEFAULT 0 CHECK(bytes>=0),
    error_code text,
    accessed_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX playback_artifact_eviction ON playback_artifacts(accessed_at,id);
CREATE TABLE playback_assets (
    artifact_id uuid NOT NULL REFERENCES playback_artifacts(id) ON DELETE CASCADE,
    name text NOT NULL CHECK(name ~ '^(index[.]m3u8|init[.]mp4|subtitles[.]vtt|segment_[0-9]{6}[.]m4s)$'),
    size bigint NOT NULL CHECK(size>=0),
    file_revision text NOT NULL CHECK(file_revision ~ '^[a-f0-9]{64}$'),
    PRIMARY KEY(artifact_id,name)
);
ALTER TABLE playback_sessions ADD COLUMN artifact_id uuid REFERENCES playback_artifacts(id) ON DELETE SET NULL;
CREATE INDEX playback_artifact_consumers ON playback_sessions(artifact_id,expires_at) WHERE NOT cancelled;
CREATE TABLE playback_cache_garbage (
    directory uuid PRIMARY KEY
);
INSERT INTO playback_cache_garbage(directory)
SELECT id FROM playback_sessions WHERE plan->>'mode'<>'direct' OR plan->>'subtitle_track' IS NOT NULL OR subtitle_file_id IS NOT NULL;
UPDATE playback_sessions SET cancelled=true WHERE NOT cancelled;
DELETE FROM jobs WHERE kind='transcode';
