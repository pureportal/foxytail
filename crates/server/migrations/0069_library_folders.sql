CREATE TABLE library_folders (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('movie','series','anime','music','adult')),
    path text NOT NULL UNIQUE,
    available boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX library_folders_library ON library_folders(library_id, kind);

INSERT INTO library_folders(id, library_id, kind, path, available)
SELECT gen_random_uuid(), id, kind, root, available FROM libraries;

ALTER TABLE libraries DROP COLUMN root, DROP COLUMN kind;

ALTER TABLE acquisitions
    ADD COLUMN folder_id uuid REFERENCES library_folders(id) ON DELETE SET NULL;
ALTER TABLE request_search_monitors
    ADD COLUMN automatic_folder_id uuid REFERENCES library_folders(id) ON DELETE SET NULL;

CREATE FUNCTION library_protection_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    target_profile uuid;
BEGIN
    IF OLD.protected IS DISTINCT FROM NEW.protected THEN
        FOR target_profile IN
            SELECT g.profile_id FROM library_grants g WHERE g.library_id=NEW.id
            UNION
            SELECT p.id FROM profiles p JOIN accounts a ON a.id=p.account_id WHERE a.admin
        LOOP
            PERFORM invalidate_profile_permissions(target_profile);
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER library_protection_changed AFTER UPDATE OF protected ON libraries
FOR EACH ROW EXECUTE FUNCTION library_protection_changed();
