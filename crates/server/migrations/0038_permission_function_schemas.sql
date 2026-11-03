DO $$
DECLARE
    installation_schema text := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.invalidate_profile_permissions(uuid) SET search_path TO pg_catalog,%I,pg_temp',installation_schema,installation_schema);
    EXECUTE format('ALTER FUNCTION %I.library_grant_removed() SET search_path TO pg_catalog,%I,pg_temp',installation_schema,installation_schema);
    EXECUTE format('ALTER FUNCTION %I.profile_adult_changed() SET search_path TO pg_catalog,%I,pg_temp',installation_schema,installation_schema);
    EXECUTE format('ALTER FUNCTION %I.account_roles_changed() SET search_path TO pg_catalog,%I,pg_temp',installation_schema,installation_schema);
END;
$$;

CREATE INDEX profile_unlocked_sessions ON sessions(profile_id) WHERE unlocked_until IS NOT NULL;
CREATE INDEX profile_playback_sessions ON playback_sessions(profile_id) WHERE NOT cancelled;
