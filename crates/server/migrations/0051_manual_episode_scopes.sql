UPDATE requests SET source_metadata = NULL WHERE source_metadata = 'null'::jsonb;

INSERT INTO request_episodes(request_id, season, episode)
SELECT id,
       CASE WHEN scope->>'type' = 'absolute_episode' THEN 0 ELSE (scope->>'season')::integer END,
       (scope->>'episode')::integer
FROM requests
WHERE source_metadata IS NULL
  AND scope->>'type' IN ('episode', 'absolute_episode')
ON CONFLICT (request_id, season, episode) DO NOTHING;
