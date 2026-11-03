UPDATE metadata_sources tags
SET payload = tags.payload #- '{fields,title}'
FROM items i
JOIN metadata_sources file ON file.item_id = i.id AND file.source = 'file'
WHERE tags.item_id = i.id
  AND tags.source = 'tags'
  AND i.kind = 'movie'
  AND file.payload->'external_ids' <> '{}'::jsonb
  AND tags.payload->'fields' ? 'title';

UPDATE items i
SET title = file.payload->'fields'->>'title',
    sort_title = lower(file.payload->'fields'->>'title'),
    metadata_provenance = jsonb_set(i.metadata_provenance, '{title}', '{"source":"file"}'::jsonb)
FROM metadata_sources file
WHERE file.item_id = i.id
  AND file.source = 'file'
  AND i.kind = 'movie'
  AND i.metadata_provenance->'title'->>'source' = 'tags'
  AND NOT ('title' = ANY(i.locked_fields))
  AND file.payload->'external_ids' <> '{}'::jsonb
  AND file.payload->'fields'->>'title' IS NOT NULL;

UPDATE movie_works w
SET title = i.title,
    sort_title = lower(i.title)
FROM items i
WHERE i.library_id = w.library_id
  AND i.kind = 'movie'
  AND i.external_ids->'tmdb:movie'->>'id' = w.external_ids->'tmdb:movie'->>'id'
  AND i.metadata_provenance->'title'->>'source' = 'file'
  AND w.title IS DISTINCT FROM i.title;
