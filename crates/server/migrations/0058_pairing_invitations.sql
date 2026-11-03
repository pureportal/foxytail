CREATE TABLE pairing_invitations (
    id uuid PRIMARY KEY,
    secret_hash text NOT NULL UNIQUE CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
    issuer_session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    permissions_version uuid NOT NULL,
    claimed_at timestamptz,
    expires_at timestamptz NOT NULL,
    cancelled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX pairing_invitations_issuer ON pairing_invitations(issuer_session_id);
ALTER TABLE pairing ADD COLUMN invitation_id uuid UNIQUE REFERENCES pairing_invitations(id) ON DELETE CASCADE;
