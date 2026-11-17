ALTER TABLE profiles ADD COLUMN avatar bytea CHECK (octet_length(avatar) BETWEEN 1 AND 262144);

CREATE FUNCTION avatar_data_url(image bytea) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN 'data:image/jpeg;base64,' || translate(encode(image, 'base64'), E'\n', '');
