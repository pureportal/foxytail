CREATE TABLE pairing_policy (
    id boolean PRIMARY KEY CHECK (id),
    enabled boolean NOT NULL DEFAULT true,
    all_accounts boolean NOT NULL DEFAULT true,
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0)
);
INSERT INTO pairing_policy (id) VALUES (true);

CREATE TABLE pairing_approvers (
    account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE
);

ALTER TABLE pairing ADD COLUMN actor_profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE pairing DROP CONSTRAINT pairing_status_check;
ALTER TABLE pairing ADD CONSTRAINT pairing_status_check CHECK (status IN ('pending', 'approved', 'denied', 'consumed', 'cancelled', 'expired'));
CREATE INDEX pairing_expiration ON pairing (expires_at, id) WHERE status IN ('pending', 'approved');

CREATE TABLE pairing_events (
    id bigserial PRIMARY KEY,
    pairing_id uuid NOT NULL,
    event text NOT NULL CHECK (event IN ('started', 'approved', 'denied', 'issued', 'cancelled', 'expired')),
    device_name text NOT NULL,
    account_name text,
    profile_name text,
    actor_name text,
    actor_profile_name text,
    administration boolean NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION record_pairing_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN
        RETURN NEW;
    END IF;
    INSERT INTO pairing_events (pairing_id, event, device_name, account_name, profile_name, actor_name, actor_profile_name, administration)
    SELECT NEW.id,
           CASE NEW.status WHEN 'pending' THEN 'started' WHEN 'consumed' THEN 'issued' ELSE NEW.status END,
           NEW.device_name, target_account.username, target_profile.name,
           actor_account.username, actor_profile.name, NEW.administration
    FROM (SELECT 1) anchor
    LEFT JOIN accounts target_account ON target_account.id = NEW.account_id
    LEFT JOIN profiles target_profile ON target_profile.id = NEW.profile_id
    LEFT JOIN profiles actor_profile ON actor_profile.id = NEW.actor_profile_id
    LEFT JOIN accounts actor_account ON actor_account.id = actor_profile.account_id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER pairing_event_log AFTER INSERT OR UPDATE OF status ON pairing FOR EACH ROW EXECUTE FUNCTION record_pairing_event();
