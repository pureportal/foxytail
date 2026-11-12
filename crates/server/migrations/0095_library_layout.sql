DROP TABLE library_migration_files;
DROP TABLE library_migrations;
DELETE FROM jobs WHERE kind = 'library_migration';

ALTER TABLE library_folders DROP CONSTRAINT library_folders_section_check;

INSERT INTO library_folders(id, library_id, kind, path, section, root, available)
SELECT gen_random_uuid(), f.library_id, books.kind, f.path || '/' || books.directory, books.section, f.root, false
FROM library_folders f
CROSS JOIN (VALUES ('children', 'Children', 'books/children'), ('comic', 'Comics', 'books/comics'), ('manga', 'Manga', 'books/manga')) AS books(kind, directory, section)
WHERE f.section = 'books';

UPDATE library_folders SET kind = 'book', section = 'books/books', path = path || '/Books', available = false
WHERE section = 'books';

ALTER TABLE library_folders ADD CONSTRAINT library_folders_section_check CHECK (section IN (
    'movies/tv','movies/anime','movies/adult','movies/hentai',
    'series/tv','series/anime','series/adult','series/hentai',
    'books/books','books/children','books/comics','books/manga','music'
));
