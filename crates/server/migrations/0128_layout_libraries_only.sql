DELETE FROM library_folders f
WHERE f.section IS NULL
  AND EXISTS(SELECT 1 FROM library_folders s WHERE s.library_id=f.library_id AND s.section IS NOT NULL);

CREATE TEMPORARY TABLE typed_libraries ON COMMIT DROP AS
SELECT l.id FROM libraries l
WHERE EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.section IS NULL)
   OR EXISTS(SELECT 1 FROM library_folders f JOIN libraries parent ON parent.id=l.parent_id WHERE f.library_id=parent.id AND f.section IS NULL);

UPDATE request_search_monitors
SET automatic_library_id=NULL,automatic_folder_id=NULL,active_search_id=NULL,generation=gen_random_uuid(),updated_at=now()
WHERE automatic_library_id IN (SELECT id FROM typed_libraries);
DELETE FROM automatic_acquisitions WHERE library_id IN (SELECT id FROM typed_libraries);
UPDATE acquisitions SET library_id=NULL,folder_id=NULL WHERE library_id IN (SELECT id FROM typed_libraries);
DELETE FROM import_journal WHERE library_id IN (SELECT id FROM typed_libraries);
DELETE FROM playback_sessions s USING media_files f JOIN items i ON i.id=f.item_id
WHERE s.file_id=f.id AND i.library_id IN (SELECT id FROM typed_libraries);
DELETE FROM jobs WHERE state='queued' AND payload->>'library_id' IN (SELECT id::text FROM typed_libraries);
DELETE FROM libraries WHERE id IN (SELECT id FROM typed_libraries);

ALTER TABLE library_folders DROP CONSTRAINT library_folders_section_root;
ALTER TABLE library_folders ALTER COLUMN section SET NOT NULL, ALTER COLUMN root SET NOT NULL;
DROP INDEX library_folders_root_section;
CREATE UNIQUE INDEX library_folders_root_section ON library_folders(root, section);

ALTER TABLE libraries DROP COLUMN managed;
