CREATE TABLE profile_appearance (
    profile_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    theme jsonb NOT NULL CHECK (jsonb_typeof(theme) = 'object' AND octet_length(theme::text) <= 16384),
    updated_at timestamptz NOT NULL DEFAULT now()
);
