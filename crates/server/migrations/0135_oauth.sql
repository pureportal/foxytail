CREATE TABLE oauth_clients (
    client_id text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('cimd','dcr','static')),
    purpose text NOT NULL CHECK (purpose IN ('mcp','first_party')),
    client_name text NOT NULL,
    logo_uri text,
    client_uri text,
    redirect_uris text[] NOT NULL,
    application_type text NOT NULL CHECK (application_type IN ('native','web')),
    token_endpoint_auth_method text NOT NULL CHECK (token_endpoint_auth_method IN ('none','client_secret_basic','client_secret_post')),
    client_secret_hash text,
    created_at timestamptz NOT NULL,
    expires_at timestamptz,
    last_authorized_at timestamptz
);

CREATE TABLE oauth_requests (
    id text PRIMARY KEY,
    client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    redirect_uri text NOT NULL,
    scopes text[] NOT NULL,
    state text NOT NULL,
    code_challenge text NOT NULL,
    resource text NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    approval_user_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
    approval_tenant_id text,
    granted_scopes text[],
    code_hash text UNIQUE,
    code_expires_at timestamptz,
    grant_id text,
    code_used_at timestamptz
);

CREATE TABLE oauth_grants (
    id text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    tenant_id text,
    client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    scopes text[] NOT NULL,
    resource text NOT NULL,
    created_at timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz
);
CREATE INDEX oauth_grants_user ON oauth_grants(user_id, created_at DESC);

CREATE TABLE oauth_tokens (
    hash text PRIMARY KEY,
    grant_id text NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('access','refresh')),
    scopes text[] NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    rotated_at timestamptz,
    revoked_at timestamptz,
    successor_hash text,
    refresh_hash text,
    used_at timestamptz
);
CREATE INDEX oauth_tokens_grant ON oauth_tokens(grant_id);
CREATE INDEX oauth_tokens_refresh ON oauth_tokens(refresh_hash) WHERE refresh_hash IS NOT NULL;

CREATE TABLE access_tokens (
    id text PRIMARY KEY,
    hash text NOT NULL UNIQUE,
    user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    tenant_id text,
    name text NOT NULL,
    scopes text[] NOT NULL,
    resource text NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz
);
CREATE INDEX access_tokens_user ON access_tokens(user_id, created_at DESC);

CREATE TABLE tool_call_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL,
    user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    tenant_id text,
    grant_id text,
    client_id text,
    tool text NOT NULL,
    operation text,
    write boolean NOT NULL,
    outcome text NOT NULL,
    code text,
    entity_ids text[] NOT NULL,
    request_id text NOT NULL,
    script text
);
CREATE INDEX tool_call_audit_grant ON tool_call_audit(grant_id, at DESC);
CREATE INDEX tool_call_audit_at ON tool_call_audit(at);

ALTER TABLE sessions ADD COLUMN agent_grant text UNIQUE;
UPDATE sessions SET revoked=true WHERE api_token;
ALTER TABLE sessions DROP COLUMN api_token;
