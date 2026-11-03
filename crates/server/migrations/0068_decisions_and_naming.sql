CREATE TABLE decision_profiles (
    id uuid PRIMARY KEY,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    policy jsonb NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    revision bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX decision_profiles_name ON decision_profiles(lower(btrim(name)));
CREATE UNIQUE INDEX decision_profiles_one_default ON decision_profiles(is_default) WHERE is_default;

INSERT INTO decision_profiles(id,name,policy,is_default) VALUES
    ('7b5b3c10-58a4-4e6f-9a31-0d3c6a1f0001','Balanced','{"tier":"balanced","match_library_resolution":true}',true),
    ('7b5b3c10-58a4-4e6f-9a31-0d3c6a1f0002','Best quality','{"tier":"best","match_library_resolution":true}',false),
    ('7b5b3c10-58a4-4e6f-9a31-0d3c6a1f0003','Smaller files','{"tier":"compact","match_library_resolution":true,"preferences":{"codec":{"hevc":"prefer","av1":"prefer"},"source":{"remux":"avoid"}}}',false),
    ('7b5b3c10-58a4-4e6f-9a31-0d3c6a1f0004','4K HDR','{"tier":"best","target_resolution":2160,"accepted_resolutions":[2160],"preferences":{"hdr":{"sdr":"avoid","dolby_vision_hdr":"prefer","dolby_vision_hdr10_plus":"prefer","hdr10_plus":"prefer"},"codec":{"avc":"avoid"}}}',false);

ALTER TABLE libraries ADD COLUMN decision_profile_id uuid REFERENCES decision_profiles(id) ON DELETE SET NULL;

ALTER TABLE request_search_monitors
    ADD COLUMN decision_profile_id uuid REFERENCES decision_profiles(id) ON DELETE SET NULL,
    ADD COLUMN language_override text,
    ADD COLUMN season_cursor integer CHECK (season_cursor >= 0);
CREATE INDEX request_search_monitors_profile ON request_search_monitors(decision_profile_id) WHERE decision_profile_id IS NOT NULL;

ALTER TABLE release_searches ADD COLUMN season_focus integer CHECK (season_focus >= 0);

CREATE TABLE naming_schemes (
    kind text PRIMARY KEY CHECK (kind IN ('movie','series','anime')),
    folder text NOT NULL CHECK (length(folder) BETWEEN 1 AND 500),
    file text NOT NULL CHECK (length(file) BETWEEN 1 AND 500),
    updated_at timestamptz NOT NULL DEFAULT now()
);
