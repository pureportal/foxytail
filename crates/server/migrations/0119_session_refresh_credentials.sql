ALTER TABLE device_refresh_credentials RENAME TO refresh_credentials;
ALTER INDEX device_refresh_session RENAME TO refresh_credentials_session;
ALTER INDEX device_refresh_current RENAME TO refresh_credentials_current;

UPDATE sessions s
SET expires_at=LEAST(s.expires_at,COALESCE((SELECT max(r.expires_at) FROM refresh_credentials r WHERE r.session_id=s.id AND r.used_at IS NULL),clock_timestamp()))
WHERE s.device AND NOT s.revoked;
UPDATE sessions SET access_expires_at=expires_at WHERE access_expires_at IS NULL;

ALTER TABLE sessions DROP CONSTRAINT device_access_expiry;
ALTER TABLE sessions ALTER COLUMN access_expires_at SET NOT NULL;
