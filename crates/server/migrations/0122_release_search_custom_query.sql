ALTER TABLE release_searches ADD COLUMN custom_query text CHECK (char_length(custom_query) BETWEEN 2 AND 200);
