CREATE INDEX release_searches_retention ON release_searches(created_at,id);
CREATE INDEX acquisitions_release_reference ON acquisitions(release_id) WHERE release_id IS NOT NULL;
CREATE INDEX automatic_acquisitions_release_reference ON automatic_acquisitions(release_id);
