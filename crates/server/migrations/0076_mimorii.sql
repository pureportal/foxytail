CREATE TABLE mimorii_connection (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    base_url text NOT NULL,
    encrypted_token text NOT NULL,
    last_attempt_at timestamptz,
    last_sent_at timestamptz,
    last_error text,
    next_report_at timestamptz NOT NULL DEFAULT now()
);
