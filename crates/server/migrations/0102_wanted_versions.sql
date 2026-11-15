CREATE FUNCTION video_resolution_class(resolution smallint) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN CASE
    WHEN resolution >= 2160 THEN 2160
    WHEN resolution >= 1080 THEN 1080
    WHEN resolution >= 720 THEN 720
    WHEN resolution IS NOT NULL THEN 480
END;

CREATE TABLE wanted_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    versions jsonb NOT NULL,
    preferences jsonb NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO wanted_settings(versions,preferences)
SELECT
    jsonb_build_object('default', jsonb_build_object(
        'wanted', wanted.resolution,
        'fallback', least(wanted.resolution, 720),
        'fallback_after_hours', 24)),
    jsonb_build_object(
        'features', '[
            {"feature":"original_audio","wanted":true},
            {"feature":"hdr","wanted":true},
            {"feature":"surround_sound","wanted":true},
            {"feature":"bluray","wanted":true},
            {"feature":"hevc","wanted":true},
            {"feature":"trusted_groups","wanted":true},
            {"feature":"uncensored","wanted":true},
            {"feature":"dual_audio","wanted":false},
            {"feature":"dolby_vision","wanted":false},
            {"feature":"immersive_audio","wanted":false},
            {"feature":"lossless_audio","wanted":false},
            {"feature":"season_packs","wanted":false},
            {"feature":"smaller_files","wanted":false},
            {"feature":"remux","wanted":false},
            {"feature":"av1","wanted":false}
        ]'::jsonb,
        'preferred_groups', coalesce(profile.policy->'preferred_groups', '[]'::jsonb),
        'blocked_groups', coalesce(profile.policy->'blocked_groups', '[]'::jsonb),
        'excluded_words', coalesce(profile.policy->'excluded_words', '[]'::jsonb),
        'preferred_languages', coalesce(profile.policy->'preferred_languages', '[]'::jsonb))
FROM (SELECT 1) AS anchor
LEFT JOIN decision_profiles profile ON profile.is_default
CROSS JOIN LATERAL (
    SELECT CASE WHEN profile.policy->>'target_resolution' IN ('720','1080','2160')
        THEN (profile.policy->>'target_resolution')::integer ELSE 1080 END AS resolution
) wanted;

ALTER TABLE requests ADD COLUMN resolution smallint CHECK (resolution IN (480,720,1080,2160));
DROP INDEX requests_identity;
CREATE UNIQUE INDEX requests_identity ON requests(profile_id,kind,provider,external_id,scope,coalesce(resolution,0))
    WHERE external_id IS NOT NULL AND status NOT IN ('cancelled','rejected');

ALTER TABLE request_search_monitors DROP COLUMN decision_profile_id;
ALTER TABLE libraries DROP COLUMN decision_profile_id;
DROP TABLE decision_profiles;

UPDATE request_search_monitors m SET
    policy = jsonb_strip_nulls(jsonb_build_object(
        'format', CASE WHEN m.policy->>'format' IN ('flac','mp3') THEN m.policy->>'format' ELSE 'any' END,
        'resolution', CASE WHEN r.kind IN ('movie','series','anime') THEN w.versions->'default'->'wanted' END,
        'fallback_resolution', CASE WHEN r.kind IN ('movie','series','anime') THEN w.versions->'default'->'fallback' END,
        'fallback_after_hours', CASE WHEN r.kind IN ('movie','series','anime') THEN w.versions->'default'->'fallback_after_hours' ELSE '0'::jsonb END,
        'language', m.policy->'language',
        'preferences', w.preferences)),
    active_search_id = NULL,
    indexer_id = NULL,
    season_cursor = NULL,
    updated_at = now()
FROM requests r, wanted_settings w
WHERE r.id = m.request_id;

UPDATE release_searches SET policy = jsonb_strip_nulls(jsonb_build_object(
    'format', CASE WHEN policy->>'format' IN ('flac','mp3') THEN policy->>'format' ELSE 'any' END,
    'language', policy->'language'));

UPDATE release_candidates SET assessment = jsonb_set(assessment, '{format}', '"any"')
WHERE assessment->>'format' NOT IN ('any','flac','mp3');

ALTER TABLE automatic_acquisitions
    ADD COLUMN alternatives uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN release_reviewed boolean NOT NULL DEFAULT false;

ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_task_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_task_check CHECK (task IN ('import_identity','release_names','release_pick','book_explain','book_translate','book_recap','book_chapter','book_question','recommendations','request_recovery','connection_test'));
ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_result_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_result_check CHECK (result IN ('imported','rejected','review','names_found','nothing_found','answered','passed','switched','retried','waiting'));
