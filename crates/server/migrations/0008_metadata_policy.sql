ALTER TABLE libraries ADD COLUMN metadata_policy jsonb NOT NULL DEFAULT '{"order":["file","provider","tags","nfo","user"],"fields":{}}';
