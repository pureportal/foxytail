DELETE FROM release_identity_checks WHERE verdict='unsure';
ALTER TABLE release_identity_checks DROP CONSTRAINT release_identity_checks_verdict_check;
ALTER TABLE release_identity_checks ADD CONSTRAINT release_identity_checks_verdict_check CHECK (verdict IN ('same','different'));
