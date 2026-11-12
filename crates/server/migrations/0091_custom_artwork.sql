ALTER TABLE artwork_selections DROP CONSTRAINT artwork_selections_mode_check;
ALTER TABLE artwork_selections ADD CONSTRAINT artwork_selections_mode_check
    CHECK(mode IN ('local','provider','custom','none'));

CREATE OR REPLACE FUNCTION artwork_remove_remote_on_protect() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    UPDATE artwork_selections s SET
        mode=CASE WHEN s.mode='provider' OR (s.mode='custom' AND EXISTS(
            SELECT 1 FROM artwork_links a WHERE a.target_kind=s.target_kind AND a.target_id=s.target_id AND a.credit IS NOT NULL
        )) THEN 'local' ELSE s.mode END,
        generation=gen_random_uuid(),integration_id=NULL,reference=NULL,configuration_signature=NULL
        WHERE s.library_id=NEW.id;
    DELETE FROM artwork_links WHERE library_id=NEW.id AND credit IS NOT NULL;
    RETURN NULL;
END;
$$;
