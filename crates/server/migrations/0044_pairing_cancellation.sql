DELETE FROM pairing;

ALTER TABLE pairing DROP CONSTRAINT pairing_status_check;
ALTER TABLE pairing ADD CONSTRAINT pairing_status_check CHECK (status IN ('pending', 'approved', 'denied', 'consumed', 'cancelled'));
ALTER TABLE pairing ADD COLUMN session_id uuid UNIQUE REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE pairing ADD CONSTRAINT pairing_consumed_session CHECK (status <> 'consumed' OR session_id IS NOT NULL);
