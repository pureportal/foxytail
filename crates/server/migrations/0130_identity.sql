INSERT INTO users(id,display_name,created_at,updated_at)
SELECT a.id,p.name,a.created_at,a.created_at FROM accounts a LEFT JOIN profiles p ON p.account_id=a.id;

ALTER TABLE accounts
    ADD CONSTRAINT accounts_user_fkey FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE,
    DROP COLUMN username,
    DROP COLUMN password_hash;

UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE NOT api_token;
DELETE FROM refresh_credentials;

ALTER TABLE sessions
    DROP COLUMN browser_key_hash,
    ADD COLUMN auth_session text UNIQUE REFERENCES auth_sessions(id_hash) ON DELETE CASCADE,
    ADD COLUMN client_id text,
    ALTER COLUMN token_hash DROP NOT NULL,
    ADD CONSTRAINT sessions_credential CHECK ((auth_session IS NULL) = (token_hash IS NOT NULL)),
    ADD CONSTRAINT sessions_television_scope CHECK (client_id IS DISTINCT FROM 'foxytail-tv' OR NOT administration);

CREATE TABLE authorization_codes (
    code_hash text PRIMARY KEY,
    client_id text NOT NULL,
    redirect_uri text NOT NULL,
    code_challenge text NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX authorization_codes_expiry ON authorization_codes(expires_at);

UPDATE pairing SET status='cancelled',actor_profile_id=NULL WHERE status IN ('pending','approved');

ALTER TABLE pairing
    ADD COLUMN client_id text NOT NULL DEFAULT 'foxytail-tv',
    DROP COLUMN administration;
ALTER TABLE pairing ALTER COLUMN client_id DROP DEFAULT;
ALTER TABLE pairing_events DROP COLUMN administration;

CREATE OR REPLACE FUNCTION record_pairing_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN
        RETURN NEW;
    END IF;
    INSERT INTO pairing_events (pairing_id, event, device_name, account_name, profile_name, actor_name, actor_profile_name)
    SELECT NEW.id,
           CASE NEW.status WHEN 'pending' THEN 'started' WHEN 'consumed' THEN 'issued' ELSE NEW.status END,
           NEW.device_name, target_user.display_name, target_profile.name,
           actor_user.display_name, actor_profile.name
    FROM (SELECT 1) anchor
    LEFT JOIN users target_user ON target_user.id = NEW.account_id
    LEFT JOIN profiles target_profile ON target_profile.id = NEW.profile_id
    LEFT JOIN profiles actor_profile ON actor_profile.id = NEW.actor_profile_id
    LEFT JOIN users actor_user ON actor_user.id = actor_profile.account_id;
    RETURN NEW;
END;
$$;
