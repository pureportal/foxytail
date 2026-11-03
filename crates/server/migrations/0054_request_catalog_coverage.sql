CREATE TABLE request_episode_items (
    request_id uuid NOT NULL,
    season integer NOT NULL,
    episode integer NOT NULL,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    PRIMARY KEY(request_id,season,episode,item_id),
    FOREIGN KEY(request_id,season,episode) REFERENCES request_episodes(request_id,season,episode) ON DELETE CASCADE
);
CREATE INDEX request_episode_items_item ON request_episode_items(item_id,request_id);
INSERT INTO request_episode_items(request_id,season,episode,item_id)
SELECT request_id,season,episode,item_id FROM request_episodes WHERE item_id IS NOT NULL;
INSERT INTO request_items(request_id,item_id)
SELECT DISTINCT request_id,item_id FROM request_episode_items ON CONFLICT DO NOTHING;
ALTER TABLE request_episodes DROP COLUMN item_id;
CREATE INDEX request_items_item ON request_items(item_id,request_id);
CREATE INDEX movie_identifiers_lookup ON movie_identifiers(namespace,external_id,movie_id);
CREATE INDEX tv_identifiers_lookup ON tv_identifiers(namespace,external_id,series_id);
CREATE INDEX tv_identifiers_series ON tv_identifiers(series_id,namespace,external_id);
CREATE INDEX music_releases_external ON music_releases(external_id,id) WHERE external_id IS NOT NULL;
CREATE INDEX requests_catalog ON requests(kind,id)
WHERE NOT protected AND source_metadata IS NOT NULL AND status IN ('monitoring','available','needs_attention');

UPDATE request_search_monitors m SET enabled=false,generation=gen_random_uuid(),last_error='monitor_authorization_required',updated_at=now()
WHERE m.enabled AND NOT EXISTS(SELECT 1 FROM profiles p JOIN accounts a ON a.id=p.account_id WHERE p.id=m.profile_id AND p.adult AND a.adult AND a.admin);

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'request_coverage',jsonb_build_object('library_id',id),'request-coverage:' || id FROM libraries WHERE NOT protected
ON CONFLICT(idempotency_key) DO UPDATE SET
    state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,
    attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,
    available_at=now(),reschedule_requested=jobs.state='running';
