CREATE TABLE request_interests (
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(request_id,profile_id)
);
INSERT INTO request_interests(request_id,profile_id) SELECT id,profile_id FROM requests;
CREATE INDEX request_interests_profile ON request_interests(profile_id,request_id);
CREATE INDEX requests_active_target ON requests(kind,provider,external_id,protected,profile_id) WHERE status NOT IN ('cancelled','rejected');
CREATE INDEX requests_active_title ON requests(kind,lower(regexp_replace(btrim(title),'[[:space:]]+',' ','g')),protected,profile_id) WHERE external_id IS NULL AND status NOT IN ('cancelled','rejected');
