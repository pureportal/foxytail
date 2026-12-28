CREATE FUNCTION search_text(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT btrim(regexp_replace(
        translate(
            replace(replace(replace(lower(value),'ß','ss'),'æ','ae'),'œ','oe'),
            'àáâãäåāăąçćčďđèéêëēėęěğìíîïīįıłñńňòóôõöøōőřśšşșťțţùúûüūůűųýÿžźż''’`´',
            'aaaaaaaaacccddeeeeeeeegiiiiiiilnnnoooooooorsssstttuuuuuuuuyyzzz'
        ),
        '[[:punct:][:space:]]+',' ','g'
    ))
$$;

CREATE FUNCTION title_match(names text, wanted text) RETURNS real LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
    listed text := E'\n' || names || E'\n';
    spaced text := ' ' || translate(names, E'\n', ' ');
    similarity real;
BEGIN
    IF wanted='' OR names IS NULL THEN
        RETURN 0;
    ELSIF position(E'\n' || wanted || E'\n' IN listed)>0 THEN
        RETURN 6;
    ELSIF position(E'\n' || wanted IN listed)>0 THEN
        RETURN 5;
    ELSIF position(' ' || wanted IN spaced)>0 THEN
        RETURN 4;
    ELSIF NOT EXISTS(SELECT 1 FROM unnest(string_to_array(wanted,' ')) AS word WHERE position(' ' || word IN spaced)=0) THEN
        RETURN 3;
    ELSIF position(wanted IN names)>0 THEN
        RETURN 2;
    ELSIF length(wanted)<4 THEN
        RETURN 0;
    END IF;
    similarity := public.word_similarity(wanted,names);
    IF similarity<0.4 OR EXISTS(
        SELECT 1 FROM unnest(string_to_array(wanted,' ')) AS word
        WHERE CASE WHEN word ~ '^(19|20)[0-9]{2}$' THEN false
            WHEN word ~ '[0-9]' THEN position(' ' || word IN spaced)=0
            ELSE length(word)>3 AND public.word_similarity(word,names)<0.3 END
    ) THEN
        RETURN 0;
    END IF;
    RETURN similarity;
END
$$;

ALTER TABLE title_details ADD COLUMN search_names text NOT NULL DEFAULT '';
UPDATE title_details SET search_names=coalesce(search_text(details->>'original_title'),''),fetched_at='-infinity';

CREATE TABLE title_people (
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    provider_id text NOT NULL,
    position integer NOT NULL,
    name text NOT NULL,
    search_name text NOT NULL,
    role text,
    profile text,
    PRIMARY KEY (entity,provider_id,position)
);
INSERT INTO title_people(entity,provider_id,position,name,search_name,role,profile)
SELECT d.entity,d.provider_id,person.position,person.value->>'name',search_text(person.value->>'name'),person.value->>'role',person.value->>'profile'
FROM title_details d
CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.details->'cast','[]') || coalesce(d.details->'crew','[]')) WITH ORDINALITY AS person(value,position);
CREATE INDEX title_people_name ON title_people(search_name);
CREATE INDEX title_people_search ON title_people USING gin(search_name public.gin_trgm_ops);

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'title_details',jsonb_build_object('library_id',id),'title-details:' || id
FROM libraries
WHERE NOT protected
ON CONFLICT (idempotency_key) DO UPDATE SET state='queued',attempts=0,available_at=now() WHERE jobs.state<>'running';
