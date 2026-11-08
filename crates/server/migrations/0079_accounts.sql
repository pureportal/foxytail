DO $$
DECLARE
    extra record;
    base text;
    candidate text;
    suffix integer;
    created uuid;
BEGIN
    FOR extra IN
        SELECT p.id, p.name, p.adult profile_adult, a.password_hash, a.admin, a.adult account_adult, a.pin_hash
        FROM profiles p
        JOIN accounts a ON a.id = p.account_id
        WHERE p.id <> (
            SELECT kept.id FROM profiles kept
            WHERE kept.account_id = p.account_id
            ORDER BY kept.adult DESC, kept.name, kept.id
            LIMIT 1
        )
        ORDER BY a.username, p.name, p.id
    LOOP
        base := coalesce(nullif(btrim(extra.name), ''), 'Account');
        candidate := left(base, 64);
        suffix := 1;
        WHILE EXISTS (SELECT 1 FROM accounts WHERE lower(username) = lower(candidate)) LOOP
            suffix := suffix + 1;
            candidate := left(base, 56) || ' ' || suffix;
        END LOOP;
        created := gen_random_uuid();
        INSERT INTO accounts(id, username, password_hash, admin, adult, pin_hash)
        VALUES (
            created,
            candidate,
            extra.password_hash,
            extra.admin AND extra.account_adult AND extra.profile_adult,
            extra.account_adult AND extra.profile_adult,
            extra.pin_hash
        );
        UPDATE profiles SET account_id = created WHERE id = extra.id;
        UPDATE sessions SET account_id = created WHERE profile_id = extra.id;
        UPDATE pairing SET account_id = created WHERE profile_id = extra.id;
    END LOOP;
END;
$$;

UPDATE accounts a SET adult = a.adult AND p.adult FROM profiles p WHERE p.account_id = a.id;
UPDATE accounts SET admin = admin AND adult;

DROP TRIGGER profile_adult_changed ON profiles;
DROP FUNCTION profile_adult_changed();
ALTER TABLE profiles DROP COLUMN adult;
CREATE UNIQUE INDEX profiles_account ON profiles(account_id);

ALTER TABLE accounts
    ADD COLUMN child boolean NOT NULL DEFAULT false,
    ADD COLUMN unlock_minutes integer NOT NULL DEFAULT 15 CHECK (unlock_minutes IN (5, 15, 30, 60)),
    ADD CONSTRAINT accounts_admin_adult CHECK (NOT admin OR adult),
    ADD CONSTRAINT accounts_child CHECK (NOT child OR NOT adult);

CREATE OR REPLACE FUNCTION account_roles_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    target_profile uuid;
BEGIN
    IF OLD.admin IS DISTINCT FROM NEW.admin
        OR OLD.adult IS DISTINCT FROM NEW.adult
        OR OLD.child IS DISTINCT FROM NEW.child THEN
        FOR target_profile IN SELECT id FROM profiles WHERE account_id = NEW.id LOOP
            PERFORM invalidate_profile_permissions(target_profile);
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER account_roles_changed ON accounts;
CREATE TRIGGER account_roles_changed AFTER UPDATE OF admin, adult, child ON accounts
FOR EACH ROW EXECUTE FUNCTION account_roles_changed();

DO $$
DECLARE
    installation_schema text := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.account_roles_changed() SET search_path TO pg_catalog,%I,pg_temp', installation_schema, installation_schema);
END;
$$;

ALTER TABLE sessions
    ADD COLUMN locked boolean NOT NULL DEFAULT false,
    ADD COLUMN temporary boolean NOT NULL DEFAULT false,
    ADD COLUMN settings_until timestamptz;

ALTER TABLE pairing ADD COLUMN temporary boolean NOT NULL DEFAULT false;
