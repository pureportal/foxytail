UPDATE libraries
SET scan_interval_seconds = 86400,
    next_scan_at = now() + interval '1 day',
    scan_schedule_revision = scan_schedule_revision + 1
WHERE scan_interval_seconds IS NULL;

ALTER TABLE libraries DROP CONSTRAINT library_scan_schedule;
ALTER TABLE libraries
    ALTER COLUMN scan_interval_seconds SET DEFAULT 86400,
    ALTER COLUMN scan_interval_seconds SET NOT NULL,
    ALTER COLUMN next_scan_at SET DEFAULT now() + interval '1 day',
    ALTER COLUMN next_scan_at SET NOT NULL,
    ADD CONSTRAINT library_scan_schedule CHECK (
        scan_interval_seconds BETWEEN 300 AND 2592000 AND scan_interval_seconds % 60 = 0
    );
DROP INDEX libraries_scan_due;
CREATE INDEX libraries_scan_due ON libraries(next_scan_at, id);

DROP TRIGGER library_protection_changed ON libraries;
DROP FUNCTION library_protection_changed();
DROP TABLE library_grants;
DROP FUNCTION library_grant_removed();

ALTER TABLE accounts
    ADD COLUMN birth_year smallint,
    ADD COLUMN rating_offset smallint NOT NULL DEFAULT 0 CHECK (rating_offset BETWEEN -4 AND 4);
UPDATE accounts SET birth_year = extract(year FROM now())::smallint WHERE child;
ALTER TABLE accounts
    ADD CONSTRAINT accounts_birth_year CHECK (
        (child AND birth_year BETWEEN 1900 AND 2200) OR (NOT child AND birth_year IS NULL AND rating_offset = 0)
    );

DROP TRIGGER account_roles_changed ON accounts;
CREATE OR REPLACE FUNCTION account_roles_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    target_profile uuid;
BEGIN
    IF OLD.admin IS DISTINCT FROM NEW.admin
        OR OLD.adult IS DISTINCT FROM NEW.adult
        OR OLD.child IS DISTINCT FROM NEW.child
        OR OLD.birth_year IS DISTINCT FROM NEW.birth_year
        OR OLD.rating_offset IS DISTINCT FROM NEW.rating_offset THEN
        FOR target_profile IN SELECT id FROM profiles WHERE account_id = NEW.id LOOP
            PERFORM invalidate_profile_permissions(target_profile);
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER account_roles_changed AFTER UPDATE OF admin, adult, child, birth_year, rating_offset ON accounts
FOR EACH ROW EXECUTE FUNCTION account_roles_changed();

CREATE FUNCTION allowed_rating(birth_year integer, rating_offset integer) RETURNS integer
LANGUAGE sql STABLE AS $$
    WITH age AS (
        SELECT least(18, greatest(0, extract(year FROM now())::integer - birth_year)) AS value
    ), tiers AS (
        SELECT tier FROM unnest(ARRAY[0, 6, 12, 16, 18]) AS tier
    )
    SELECT CASE
        WHEN rating_offset > 0 THEN coalesce(
            (SELECT tier FROM tiers, age WHERE tier > age.value ORDER BY tier OFFSET rating_offset - 1 LIMIT 1),
            18
        )
        WHEN rating_offset < 0 THEN coalesce(
            (SELECT tier FROM tiers, age WHERE tier < age.value ORDER BY tier DESC OFFSET -rating_offset - 1 LIMIT 1),
            0
        )
        ELSE (SELECT value FROM age)
    END
$$;

CREATE FUNCTION title_minimum_age(title_entity text, title_external_ids jsonb) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT (d.details->>'minimum_age')::integer
    FROM title_details d
    WHERE d.provider = 'tmdb'
        AND d.entity = title_entity
        AND d.provider_id = title_external_ids->('tmdb:' || title_entity)->>'id'
$$;

CREATE FUNCTION item_minimum_age(item uuid, item_kind text, item_external_ids jsonb) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN item_kind IN ('music', 'children') THEN 0
        WHEN item_kind = 'movie' THEN coalesce(
            title_minimum_age('movie', item_external_ids),
            (SELECT title_minimum_age('movie', w.external_ids) FROM movie_items m JOIN movie_works w ON w.id = m.movie_id WHERE m.item_id = item LIMIT 1)
        )
        WHEN item_kind IN ('series', 'anime') THEN coalesce(
            title_minimum_age('tv', item_external_ids),
            (SELECT title_minimum_age('tv', s.external_ids) FROM tv_episode_items m JOIN tv_episodes e ON e.id = m.episode_id JOIN tv_series s ON s.id = e.series_id WHERE m.item_id = item LIMIT 1)
        )
    END
$$;

DO $$
DECLARE
    installation_schema text := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.account_roles_changed() SET search_path TO pg_catalog,%I,pg_temp', installation_schema, installation_schema);
    EXECUTE format('ALTER FUNCTION %I.allowed_rating(integer, integer) SET search_path TO pg_catalog,%I,pg_temp', installation_schema, installation_schema);
    EXECUTE format('ALTER FUNCTION %I.title_minimum_age(text, jsonb) SET search_path TO pg_catalog,%I,pg_temp', installation_schema, installation_schema);
    EXECUTE format('ALTER FUNCTION %I.item_minimum_age(uuid, text, jsonb) SET search_path TO pg_catalog,%I,pg_temp', installation_schema, installation_schema);
END;
$$;

UPDATE title_details SET fetched_at = '-infinity';
INSERT INTO jobs(id, kind, payload, idempotency_key)
SELECT gen_random_uuid(), 'title_details', jsonb_build_object('library_id', id), 'title-details:' || id
FROM libraries
WHERE NOT protected
ON CONFLICT (idempotency_key) DO NOTHING;

UPDATE sessions SET revoked = true WHERE temporary;
ALTER TABLE sessions DROP COLUMN temporary, ADD COLUMN shared boolean NOT NULL DEFAULT false;
ALTER TABLE pairing DROP COLUMN temporary, ADD COLUMN shared boolean NOT NULL DEFAULT false;

CREATE TABLE pairing_viewers (
    pairing_id uuid NOT NULL REFERENCES pairing(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (pairing_id, account_id)
);

CREATE TABLE shared_device_viewers (
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, account_id)
);
CREATE INDEX shared_device_viewers_account ON shared_device_viewers(account_id);

CREATE TABLE session_party (
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, account_id)
);
CREATE INDEX session_party_account ON session_party(account_id);
