ALTER TABLE music_queues ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0);
ALTER TABLE playback_sessions ADD COLUMN music_only boolean NOT NULL DEFAULT false;
ALTER TABLE playback_sessions ADD COLUMN profile_id uuid REFERENCES profiles(id);
UPDATE playback_sessions p SET profile_id=s.profile_id FROM sessions s WHERE s.id=p.session_id;
ALTER TABLE playback_sessions ALTER COLUMN profile_id SET NOT NULL;
