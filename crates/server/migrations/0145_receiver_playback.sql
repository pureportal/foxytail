ALTER TABLE remote_receivers
    ADD COLUMN playback jsonb,
    ADD COLUMN playback_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN playback_protected boolean NOT NULL DEFAULT false;
