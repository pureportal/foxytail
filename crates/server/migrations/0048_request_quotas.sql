CREATE TABLE request_quota_policies (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    protected boolean NOT NULL,
    daily_limit integer CHECK (daily_limit BETWEEN 0 AND 10000),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    PRIMARY KEY (profile_id, protected)
);

CREATE TABLE request_quota_usage (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    protected boolean NOT NULL,
    used_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (profile_id, request_id)
);

CREATE INDEX request_quota_usage_window ON request_quota_usage(profile_id, protected, used_at DESC);

INSERT INTO request_quota_usage(profile_id, request_id, protected, used_at)
SELECT interests.profile_id, interests.request_id, requests.protected, interests.created_at
FROM request_interests interests
JOIN requests ON requests.id = interests.request_id
WHERE interests.created_at > clock_timestamp() - interval '24 hours';
