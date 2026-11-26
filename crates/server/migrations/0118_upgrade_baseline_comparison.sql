UPDATE request_search_monitors
SET policy = jsonb_set(policy, '{upgrade}', policy->'upgrade' || '{"languages":[],"codec":"av1","hdr":"sdr","bitrate_kbps":null,"breakdown":[]}'::jsonb)
WHERE jsonb_typeof(policy->'upgrade') = 'object';

UPDATE release_searches
SET policy = jsonb_set(policy, '{upgrade}', policy->'upgrade' || '{"languages":[],"codec":"av1","hdr":"sdr","bitrate_kbps":null,"breakdown":[]}'::jsonb)
WHERE jsonb_typeof(policy->'upgrade') = 'object';
