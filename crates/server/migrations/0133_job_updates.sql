ALTER TABLE provider_operations ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE provider_operations SET updated_at=created_at;

CREATE FUNCTION provider_operation_touched() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER provider_operation_touched BEFORE UPDATE ON provider_operations
FOR EACH ROW EXECUTE FUNCTION provider_operation_touched();
