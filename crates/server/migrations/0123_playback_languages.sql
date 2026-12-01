CREATE TABLE profile_playback_languages (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    category text NOT NULL CHECK (category IN ('movies', 'series', 'anime')),
    audio_languages text[] NOT NULL CHECK (cardinality(audio_languages) <= 8),
    subtitle_mode text NOT NULL CHECK (subtitle_mode IN ('off', 'forced', 'foreign', 'always')),
    subtitle_languages text[] NOT NULL CHECK (cardinality(subtitle_languages) <= 8),
    hearing_impaired boolean NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, category)
);

CREATE TABLE profile_title_languages (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    movie_id uuid REFERENCES movie_works(id) ON DELETE CASCADE,
    series_id uuid REFERENCES tv_series(id) ON DELETE CASCADE,
    audio_language text CHECK (char_length(audio_language) BETWEEN 2 AND 3),
    subtitle_mode text CHECK (subtitle_mode IN ('off', 'forced', 'foreign', 'always')),
    subtitle_language text CHECK (char_length(subtitle_language) BETWEEN 2 AND 3),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(movie_id, series_id) = 1),
    CHECK (subtitle_language IS NULL OR subtitle_mode IN ('foreign', 'always'))
);

CREATE UNIQUE INDEX profile_title_languages_movie ON profile_title_languages(profile_id, movie_id) WHERE movie_id IS NOT NULL;
CREATE UNIQUE INDEX profile_title_languages_series ON profile_title_languages(profile_id, series_id) WHERE series_id IS NOT NULL;

UPDATE device_settings SET settings = settings #- '{playback,languages}', revision = revision + 1, updated_at = now() WHERE settings->'playback' ? 'languages';
