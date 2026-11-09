ALTER TABLE integrations ADD COLUMN priority integer;
UPDATE integrations SET priority=ranked.position
FROM (
    SELECT i.id,row_number() OVER (ORDER BY (SELECT count(*) FROM request_search_monitors m WHERE m.indexer_id=i.id) DESC,i.name,i.id) position
    FROM integrations i WHERE i.kind='newznab'
) ranked
WHERE integrations.id=ranked.id;
ALTER TABLE integrations ADD CONSTRAINT integrations_indexer_priority CHECK ((kind='newznab')=(priority IS NOT NULL AND priority>0));
ALTER TABLE request_search_monitors ALTER COLUMN indexer_id DROP NOT NULL;
UPDATE request_search_monitors SET indexer_id=NULL,season_cursor=NULL WHERE active_search_id IS NULL;
