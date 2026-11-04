CREATE FUNCTION probe_video_resolution(probe jsonb) RETURNS smallint
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN (
    SELECT CASE
        WHEN dimensions.size >= 3672 THEN 4320
        WHEN dimensions.size >= 1836 THEN 2160
        WHEN dimensions.size >= 1224 THEN 1440
        WHEN dimensions.size >= 918 THEN 1080
        WHEN dimensions.size >= 612 THEN 720
        WHEN dimensions.size >= 490 THEN 576
        WHEN dimensions.size >= 408 THEN 480
        ELSE 360
    END
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(probe->'streams') = 'array' THEN probe->'streams' ELSE '[]'::jsonb END) WITH ORDINALITY AS stream(value, position)
    CROSS JOIN LATERAL (
        SELECT
            CASE WHEN jsonb_typeof(stream.value->'width') = 'number' THEN (stream.value->>'width')::numeric END AS width,
            CASE WHEN jsonb_typeof(stream.value->'height') = 'number' THEN (stream.value->>'height')::numeric END AS height
    ) frame
    CROSS JOIN LATERAL (
        SELECT greatest(least(frame.width, frame.height), greatest(frame.width, frame.height) * 9 / 16) AS size
    ) dimensions
    WHERE stream.value->>'codec_type' = 'video'
        AND coalesce(stream.value->'disposition'->>'attached_pic', '0') <> '1'
        AND frame.width > 0
        AND frame.height > 0
    ORDER BY stream.position
    LIMIT 1
);

ALTER TABLE media_files
    ADD COLUMN video_resolution smallint GENERATED ALWAYS AS (probe_video_resolution(probe)) STORED;

CREATE INDEX media_files_item ON media_files(item_id);
