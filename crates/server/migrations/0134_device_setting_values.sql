UPDATE device_settings
SET settings=jsonb_set(settings,'{playback,subtitle_font}','"sans_serif"')
WHERE settings->'playback'->>'subtitle_font'='sans-serif';

UPDATE device_settings
SET settings=jsonb_set(settings,'{offline,quality}',CASE settings->'offline'->>'quality' WHEN '1080p' THEN '"full_hd"'::jsonb ELSE '"hd"'::jsonb END)
WHERE settings->'offline'->>'quality' IN ('1080p','720p');
