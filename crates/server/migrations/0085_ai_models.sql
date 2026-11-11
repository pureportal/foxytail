ALTER TABLE ai_connections ADD COLUMN model text CHECK (model IS NULL OR length(model) BETWEEN 1 AND 200);
ALTER TABLE ai_connections ADD COLUMN models text[] NOT NULL DEFAULT '{}' CHECK (cardinality(models) <= 200);
