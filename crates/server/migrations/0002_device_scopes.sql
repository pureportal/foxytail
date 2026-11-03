ALTER TABLE sessions ADD COLUMN administration BOOLEAN NOT NULL DEFAULT false;
UPDATE sessions SET administration = true WHERE NOT device;
ALTER TABLE pairing ADD COLUMN administration BOOLEAN NOT NULL DEFAULT false;
