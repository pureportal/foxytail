CREATE TABLE downloader_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    host text NOT NULL DEFAULT '' CHECK (length(host) <= 253),
    port integer NOT NULL DEFAULT 563 CHECK (port BETWEEN 1 AND 65535),
    username text NOT NULL DEFAULT '' CHECK (length(username) <= 1024),
    encrypted_password text,
    connections integer NOT NULL DEFAULT 10 CHECK (connections BETWEEN 1 AND 32),
    tls boolean NOT NULL DEFAULT true,
    vpn text NOT NULL DEFAULT 'none' CHECK (vpn IN ('none','nordvpn','wireguard')),
    encrypted_vpn_secret text,
    vpn_country text CHECK (vpn_country IS NULL OR vpn_country ~ '^[A-Z]{2}$'),
    state text NOT NULL DEFAULT 'unconfigured' CHECK (state IN ('unconfigured','connecting','ready','failed')),
    state_message text CHECK (length(state_message) <= 500),
    revision bigint NOT NULL DEFAULT 1,
    checked_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((vpn = 'none') = (encrypted_vpn_secret IS NULL))
);
INSERT INTO downloader_settings DEFAULT VALUES;

WITH orphaned AS (
    UPDATE acquisitions SET status='missing',details=details||'{"submission_error":"downloader_replaced"}'
    WHERE status IN ('pending_submission','submitting','submission_unknown','retry_unknown','submitted','queued','paused','downloading','post_processing')
    RETURNING request_id
)
UPDATE requests SET status='needs_attention',reason='download_missing',updated_at=now()
WHERE id IN (SELECT request_id FROM orphaned) AND status IN ('selected','submitted','downloading');
INSERT INTO request_history(request_id,status,reason)
SELECT id,'needs_attention','download_missing' FROM requests
WHERE status='needs_attention' AND reason='download_missing' AND updated_at>=now()-interval '1 minute';

DELETE FROM download_submissions;
UPDATE automatic_acquisitions SET state='cancelled',error_code='downloader_replaced',updated_at=now() WHERE state IN ('queued','staged');
DELETE FROM jobs WHERE kind IN ('reconcile','download_submit');

ALTER TABLE acquisitions DROP COLUMN integration_id;
ALTER TABLE acquisitions RENAME COLUMN nzo_id TO download_id;
UPDATE acquisitions SET details=(details-'previous_nzo_id')||jsonb_build_object('previous_download_id',details->'previous_nzo_id') WHERE details ? 'previous_nzo_id';

ALTER TABLE request_search_monitors DROP CONSTRAINT monitor_automatic_target;
ALTER TABLE request_search_monitors DROP COLUMN automatic_downloader_id;
ALTER TABLE request_search_monitors DROP COLUMN automatic_category;

ALTER TABLE automatic_acquisitions DROP COLUMN downloader_id;
ALTER TABLE automatic_acquisitions DROP COLUMN downloader_signature;
ALTER TABLE automatic_acquisitions DROP COLUMN category;

ALTER TABLE download_submissions DROP COLUMN configuration_signature;
ALTER TABLE download_submissions DROP COLUMN category;

DELETE FROM provider_operations WHERE integration_id IN (SELECT id FROM integrations WHERE kind IN ('foxytail','sabnzbd'));
DELETE FROM integrations WHERE kind IN ('foxytail','sabnzbd');
