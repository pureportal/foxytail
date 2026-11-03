ALTER TABLE artwork_blobs DROP CONSTRAINT artwork_blobs_width_check;
ALTER TABLE artwork_blobs ADD CONSTRAINT artwork_blobs_width_check CHECK (width BETWEEN 1 AND 780);
