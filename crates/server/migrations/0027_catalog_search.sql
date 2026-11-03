CREATE FUNCTION catalog_alias_text(value jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN (
    SELECT coalesce(string_agg(alias #>> '{}', ' '), '')
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(value) = 'array' THEN value ELSE '[]'::jsonb END) alias
    WHERE jsonb_typeof(alias) = 'string'
);

ALTER TABLE items
    ADD COLUMN search_aliases text GENERATED ALWAYS AS (catalog_alias_text(metadata->'aliases')) STORED,
    ADD COLUMN search_document tsvector GENERATED ALWAYS AS (
        to_tsvector('simple'::regconfig, title || ' ' || coalesce(catalog_alias_text(metadata->'aliases'), ''))
    ) STORED;

CREATE INDEX items_search_document ON items USING gin(search_document);
CREATE INDEX items_search_aliases ON items USING gin(search_aliases public.gin_trgm_ops);
CREATE INDEX items_recent ON items(created_at DESC, id DESC);
DROP INDEX items_library;
CREATE INDEX items_library ON items(library_id, created_at DESC, id DESC);
