ALTER TABLE wanted_settings
    ADD COLUMN upgrades boolean NOT NULL DEFAULT false,
    ADD COLUMN upgrades_profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL;

ALTER TABLE requests ADD COLUMN upgrade_of uuid;
DROP INDEX requests_identity;
CREATE UNIQUE INDEX requests_identity ON requests(profile_id,kind,provider,external_id,scope,coalesce(resolution,0),coalesce(upgrade_of,'00000000-0000-0000-0000-000000000000'::uuid))
    WHERE external_id IS NOT NULL AND status NOT IN ('cancelled','rejected');
CREATE INDEX requests_upgrade_of ON requests(upgrade_of) WHERE upgrade_of IS NOT NULL;

CREATE TABLE quality_upgrade_checks (
    movie_id uuid PRIMARY KEY REFERENCES movie_works(id) ON DELETE CASCADE,
    file_id uuid NOT NULL,
    request_id uuid REFERENCES requests(id) ON DELETE SET NULL,
    checked_at timestamptz NOT NULL,
    next_check_at timestamptz NOT NULL
);
CREATE INDEX quality_upgrade_checks_due ON quality_upgrade_checks(next_check_at);
