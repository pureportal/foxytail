UPDATE playback_sessions
SET plan = jsonb_set(
    plan || jsonb_build_object(
        'audio_conversion', plan->>'audio_codec' <> '' AND plan->>'mode' IN ('audio-transcode','video-transcode'),
        'subtitle_embedded', false
    ),
    '{output,audio_channels}',
    to_jsonb(CASE WHEN plan->>'audio_codec' IN ('ac3','eac3') AND plan->>'mode' IN ('audio-transcode','video-transcode') THEN 6 ELSE 2 END)
);
