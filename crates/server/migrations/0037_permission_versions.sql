ALTER TABLE profiles ADD COLUMN permissions_version uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION invalidate_profile_permissions(target_profile uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE profiles SET permissions_version=gen_random_uuid() WHERE id=target_profile;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    UPDATE sessions SET unlocked_until=NULL WHERE profile_id=target_profile AND unlocked_until IS NOT NULL;
    UPDATE playback_sessions SET cancelled=true WHERE profile_id=target_profile AND NOT cancelled;
END;
$$;

CREATE FUNCTION library_grant_removed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM invalidate_profile_permissions(OLD.profile_id);
    RETURN OLD;
END;
$$;

CREATE TRIGGER library_grant_removed AFTER DELETE ON library_grants
FOR EACH ROW EXECUTE FUNCTION library_grant_removed();

CREATE FUNCTION profile_adult_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.adult IS DISTINCT FROM NEW.adult THEN
        PERFORM invalidate_profile_permissions(NEW.id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER profile_adult_changed AFTER UPDATE OF adult ON profiles
FOR EACH ROW EXECUTE FUNCTION profile_adult_changed();

CREATE FUNCTION account_roles_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    target_profile uuid;
BEGIN
    IF OLD.admin IS DISTINCT FROM NEW.admin OR OLD.adult IS DISTINCT FROM NEW.adult THEN
        FOR target_profile IN SELECT id FROM profiles WHERE account_id=NEW.id LOOP
            PERFORM invalidate_profile_permissions(target_profile);
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER account_roles_changed AFTER UPDATE OF admin,adult ON accounts
FOR EACH ROW EXECUTE FUNCTION account_roles_changed();
