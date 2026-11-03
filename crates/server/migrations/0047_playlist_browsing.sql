CREATE INDEX playlists_profile_name_id ON playlists(profile_id, lower(name), id);
