CREATE TABLE ai_sign_in_tokens (
    provider text PRIMARY KEY CHECK (provider='claude'),
    encrypted_token text NOT NULL,
    expires_at timestamptz NOT NULL
);

ALTER TABLE notifications
    DROP CONSTRAINT notifications_kind_check,
    DROP CONSTRAINT notifications_check,
    ADD COLUMN ai_provider text,
    ADD COLUMN renew_by date,
    ADD CHECK (kind IN ('ready','new_episode','approval','sign_in_ending')),
    ADD CHECK (
        (kind IN ('ready','approval'))=(request_id IS NOT NULL)
        AND (kind='new_episode')=(series_id IS NOT NULL)
        AND (kind='sign_in_ending')=(ai_provider IS NOT NULL)
        AND (kind='sign_in_ending')=(renew_by IS NOT NULL)
    );
CREATE UNIQUE INDEX notifications_sign_in ON notifications(profile_id) WHERE ai_provider IS NOT NULL;
