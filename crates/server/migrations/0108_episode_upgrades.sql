CREATE TABLE request_upgrade_files (
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    file_id uuid NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    PRIMARY KEY(request_id,file_id)
);
CREATE INDEX request_upgrade_files_file ON request_upgrade_files(file_id);

ALTER TABLE requests ADD COLUMN upgrade boolean NOT NULL DEFAULT false;
UPDATE requests SET upgrade=true WHERE upgrade_of IS NOT NULL;
INSERT INTO request_upgrade_files(request_id,file_id)
SELECT r.id,r.upgrade_of FROM requests r JOIN media_files f ON f.id=r.upgrade_of;

DROP INDEX requests_identity;
DROP INDEX requests_upgrade_of;
ALTER TABLE requests DROP COLUMN upgrade_of;
CREATE UNIQUE INDEX requests_identity ON requests(profile_id,kind,provider,external_id,scope,coalesce(resolution,0))
    WHERE external_id IS NOT NULL AND NOT upgrade AND status NOT IN ('cancelled','rejected');

CREATE TABLE movie_upgrade_checks (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    request_id uuid REFERENCES requests(id) ON DELETE SET NULL,
    checked_at timestamptz NOT NULL,
    next_check_at timestamptz NOT NULL,
    misses integer NOT NULL CHECK (misses >= 0),
    base_days integer NOT NULL CHECK (base_days > 0)
);
INSERT INTO movie_upgrade_checks(item_id,request_id,checked_at,next_check_at,misses,base_days)
SELECT DISTINCT ON (f.item_id) f.item_id,c.request_id,c.checked_at,c.next_check_at,0,30
FROM quality_upgrade_checks c JOIN media_files f ON f.id=c.file_id
ORDER BY f.item_id,c.checked_at DESC;
DROP TABLE quality_upgrade_checks;
CREATE INDEX movie_upgrade_checks_due ON movie_upgrade_checks(next_check_at);
CREATE INDEX movie_upgrade_checks_request ON movie_upgrade_checks(request_id) WHERE request_id IS NOT NULL;

CREATE TABLE season_upgrade_checks (
    series_id uuid NOT NULL REFERENCES tv_series(id) ON DELETE CASCADE,
    season integer NOT NULL,
    resolution smallint NOT NULL,
    strict boolean NOT NULL,
    request_id uuid REFERENCES requests(id) ON DELETE SET NULL,
    checked_at timestamptz NOT NULL,
    next_check_at timestamptz NOT NULL,
    misses integer NOT NULL CHECK (misses >= 0),
    base_days integer NOT NULL CHECK (base_days > 0),
    PRIMARY KEY(series_id,season,resolution,strict)
);
CREATE INDEX season_upgrade_checks_due ON season_upgrade_checks(next_check_at);
CREATE INDEX season_upgrade_checks_request ON season_upgrade_checks(request_id) WHERE request_id IS NOT NULL;
