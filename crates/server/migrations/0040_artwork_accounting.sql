CREATE INDEX item_artwork_blob ON item_artwork(library_id, fingerprint);

ALTER TABLE artwork_blobs DROP CONSTRAINT artwork_blobs_library_id_fkey;

CREATE TABLE artwork_storage (
    id boolean PRIMARY KEY CHECK (id),
    used_bytes bigint NOT NULL CHECK (used_bytes >= 0),
    maintenance_requested_at timestamptz NOT NULL DEFAULT '-infinity'
);

INSERT INTO artwork_storage(id, used_bytes)
SELECT true, coalesce(sum(bytes), 0)::bigint FROM artwork_blobs;

CREATE FUNCTION artwork_account_bytes() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE artwork_storage SET used_bytes = used_bytes + NEW.bytes WHERE id;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE artwork_storage SET used_bytes = used_bytes - OLD.bytes WHERE id;
    ELSE
        UPDATE artwork_storage SET used_bytes = used_bytes + NEW.bytes - OLD.bytes WHERE id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER artwork_account_bytes
AFTER INSERT OR DELETE OR UPDATE OF bytes ON artwork_blobs
FOR EACH ROW EXECUTE FUNCTION artwork_account_bytes();
