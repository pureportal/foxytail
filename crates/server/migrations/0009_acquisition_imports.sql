ALTER TABLE acquisitions ADD COLUMN library_id uuid REFERENCES libraries(id);
ALTER TABLE acquisitions ADD COLUMN source_directory text;

CREATE UNIQUE INDEX import_acquisition_file ON import_journal(acquisition_id,source) WHERE acquisition_id IS NOT NULL;

CREATE TABLE request_items (
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    PRIMARY KEY (request_id,item_id)
);
