ALTER TABLE book_entries ADD COLUMN languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 20);
UPDATE book_entries SET languages=ARRAY[lower(split_part(language,'-',1))] WHERE language ~* '^[a-z]{2}(-[a-z0-9]+)*$';
ALTER TABLE book_entries DROP COLUMN language;
CREATE INDEX book_entries_languages ON book_entries USING gin(languages);
UPDATE media_files f SET probe=jsonb_set(f.probe,'{book,language}',to_jsonb(b.languages[1])) FROM book_entries b WHERE b.item_id=f.item_id AND f.probe ? 'book' AND cardinality(b.languages)=1;

ALTER TABLE book_progress ADD COLUMN file_id uuid REFERENCES media_files(id) ON DELETE SET NULL;
UPDATE book_progress p SET file_id=(SELECT f.id FROM media_files f WHERE f.item_id=p.item_id AND f.available AND (p.locator LIKE 'epubcfi(%')=(f.probe->'book'->>'format' IN ('epub','azw3','mobi','azw','fb2','fbz','txt')) AND f.probe->'book'->>'format' IN ('epub','azw3','mobi','azw','fb2','fbz','txt','cbz','cbr','cb7','cbt','pdf') ORDER BY array_position(ARRAY['epub','azw3','mobi','azw','fb2','fbz','cbz','cbr','cb7','cbt','pdf','txt'],f.probe->'book'->>'format'),f.path LIMIT 1);

ALTER TABLE requests ADD COLUMN languages text[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 8);
