INSERT INTO shared_device_viewers(session_id, account_id)
SELECT s.id, a.id
FROM sessions s
JOIN accounts a ON a.created_at > s.created_at
WHERE s.shared AND NOT s.revoked AND s.expires_at > now()
ON CONFLICT DO NOTHING;
