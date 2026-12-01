use super::{
    languages::{Preference, SubtitleMode},
    tracks::{self, SidecarSubtitle, Track},
};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct AutomaticTracks {
    pub audio_track: Option<u32>,
    pub subtitle_track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
}

#[derive(Clone, Copy)]
enum Subtitle<'a> {
    Embedded(&'a Track),
    Sidecar(&'a SidecarSubtitle),
}

impl<'a> Subtitle<'a> {
    fn language(self) -> Option<&'a str> {
        match self {
            Self::Embedded(track) => track.language.as_deref(),
            Self::Sidecar(sidecar) => sidecar.language.as_deref(),
        }
    }

    fn forced(self) -> bool {
        match self {
            Self::Embedded(track) => track.forced,
            Self::Sidecar(sidecar) => sidecar.forced,
        }
    }

    fn hearing_impaired(self) -> bool {
        match self {
            Self::Embedded(track) => track.hearing_impaired,
            Self::Sidecar(sidecar) => sidecar.hearing_impaired,
        }
    }

    fn default(self) -> bool {
        match self {
            Self::Embedded(track) => track.default,
            Self::Sidecar(sidecar) => sidecar.default,
        }
    }

    fn bitmap(self) -> bool {
        matches!(self, Self::Embedded(track) if tracks::bitmap_subtitle(&track.codec))
    }
}

fn audio_track<'a>(tracks: &'a [Track], preference: &Preference) -> Option<&'a Track> {
    let main: Vec<&Track> = tracks
        .iter()
        .filter(|track| track.kind == "audio" && !track.commentary && !track.visual_impaired)
        .collect();
    let best = |language: &String| {
        main.iter()
            .filter(|track| track.language.as_ref() == Some(language))
            .min_by_key(|track| (!track.default, std::cmp::Reverse(track.channels)))
            .copied()
    };
    preference
        .audio
        .iter()
        .find_map(best)
        .or_else(|| main.iter().find(|track| track.default).copied())
        .or_else(|| main.first().copied())
}

pub(crate) fn choose(
    tracks: &[Track],
    sidecars: &[SidecarSubtitle],
    preference: &Preference,
) -> AutomaticTracks {
    let audio = audio_track(tracks, preference);
    let spoken = audio.and_then(|track| track.language.as_deref());
    let subtitles: Vec<Subtitle> = tracks
        .iter()
        .filter(|track| track.kind == "subtitle" && track.selectable && !track.commentary)
        .map(Subtitle::Embedded)
        .chain(
            sidecars
                .iter()
                .filter(|sidecar| sidecar.selectable)
                .map(Subtitle::Sidecar),
        )
        .collect();
    let wanted: Vec<&str> = if preference.subtitles.is_empty() {
        spoken.into_iter().collect()
    } else {
        preference.subtitles.iter().map(String::as_str).collect()
    };
    let full = || {
        wanted.iter().find_map(|language| {
            subtitles
                .iter()
                .filter(|subtitle| !subtitle.forced() && subtitle.language() == Some(language))
                .min_by_key(|subtitle| {
                    (
                        subtitle.bitmap(),
                        subtitle.hearing_impaired() != preference.hearing_impaired,
                        !subtitle.default(),
                    )
                })
                .copied()
        })
    };
    let foreign = spoken.is_some_and(|spoken| !wanted.contains(&spoken));
    let forced = || {
        subtitles
            .iter()
            .filter(|subtitle| {
                subtitle.forced() && spoken.is_some() && subtitle.language() == spoken
            })
            .min_by_key(|subtitle| (subtitle.bitmap(), !subtitle.default()))
            .copied()
    };
    let subtitle = match preference.subtitle_mode {
        SubtitleMode::Off => None,
        SubtitleMode::Forced => forced(),
        SubtitleMode::Foreign if foreign => full().or_else(forced),
        SubtitleMode::Foreign => forced(),
        SubtitleMode::Always => full().or_else(forced),
    };
    AutomaticTracks {
        audio_track: audio.map(|track| track.index),
        subtitle_track: match subtitle {
            Some(Subtitle::Embedded(track)) => Some(track.index),
            _ => None,
        },
        subtitle_file_id: match subtitle {
            Some(Subtitle::Sidecar(sidecar)) => Some(sidecar.id),
            _ => None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn file(streams: Value) -> Vec<Track> {
        tracks::inspect(&json!({ "streams": streams }))
    }

    fn preference(audio: &[&str], mode: SubtitleMode, subtitles: &[&str]) -> Preference {
        Preference {
            audio: audio.iter().map(|value| value.to_string()).collect(),
            subtitle_mode: mode,
            subtitles: subtitles.iter().map(|value| value.to_string()).collect(),
            hearing_impaired: false,
        }
    }

    fn anime() -> Vec<Track> {
        file(json!([
            {"index":0,"codec_type":"video","codec_name":"hevc"},
            {"index":1,"codec_type":"audio","codec_name":"aac","tags":{"language":"jpn"},"disposition":{"default":1}},
            {"index":2,"codec_type":"audio","codec_name":"aac","tags":{"language":"eng"}},
            {"index":3,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"eng","title":"Signs & Songs"}},
            {"index":4,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"eng","title":"Full"}},
            {"index":5,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"ger"}}
        ]))
    }

    #[test]
    fn japanese_audio_with_english_subtitles() {
        let chosen = choose(
            &anime(),
            &[],
            &preference(&["ja"], SubtitleMode::Always, &["en"]),
        );
        assert_eq!(chosen.audio_track, Some(1));
        assert_eq!(chosen.subtitle_track, Some(4));
    }

    #[test]
    fn english_dub_keeps_only_signs_when_subtitles_follow_the_audio() {
        let chosen = choose(
            &anime(),
            &[],
            &preference(&["en", "ja"], SubtitleMode::Foreign, &["en"]),
        );
        assert_eq!(chosen.audio_track, Some(2));
        assert_eq!(chosen.subtitle_track, Some(3));
    }

    #[test]
    fn foreign_audio_gets_subtitles_in_the_first_available_language() {
        let chosen = choose(
            &anime(),
            &[],
            &preference(&["fr"], SubtitleMode::Foreign, &["de", "en"]),
        );
        assert_eq!(chosen.audio_track, Some(1));
        assert_eq!(chosen.subtitle_track, Some(5));
    }

    #[test]
    fn off_means_no_subtitles_at_all() {
        let chosen = choose(&anime(), &[], &preference(&["en"], SubtitleMode::Off, &[]));
        assert_eq!(chosen.audio_track, Some(2));
        assert_eq!(chosen.subtitle_track, None);
    }

    #[test]
    fn commentary_and_description_are_never_picked_automatically() {
        let tracks = file(json!([
            {"index":1,"codec_type":"audio","codec_name":"aac","tags":{"language":"eng","title":"Commentary"},"disposition":{"default":1}},
            {"index":2,"codec_type":"audio","codec_name":"aac","tags":{"language":"eng","title":"Audio Description"}},
            {"index":3,"codec_type":"audio","codec_name":"ac3","channels":6,"tags":{"language":"eng"}},
            {"index":4,"codec_type":"audio","codec_name":"aac","channels":2,"tags":{"language":"eng"}}
        ]));
        let chosen = choose(
            &tracks,
            &[],
            &preference(&["en"], SubtitleMode::Forced, &[]),
        );
        assert_eq!(chosen.audio_track, Some(3));
    }

    #[test]
    fn text_subtitles_win_over_image_subtitles_and_sidecars_fill_gaps() {
        let tracks = file(json!([
            {"index":1,"codec_type":"audio","codec_name":"aac","tags":{"language":"eng"}},
            {"index":2,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle","tags":{"language":"ger"}},
            {"index":3,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle","tags":{"language":"eng"},"disposition":{"forced":1}}
        ]));
        let sidecar = SidecarSubtitle {
            id: Uuid::nil(),
            codec: "subrip".into(),
            language: Some("de".into()),
            title: "Film.de.srt".into(),
            default: false,
            forced: false,
            hearing_impaired: false,
            selectable: true,
        };
        let german = preference(&[], SubtitleMode::Always, &["de"]);
        let chosen = choose(&tracks, std::slice::from_ref(&sidecar), &german);
        assert_eq!(chosen.subtitle_file_id, Some(Uuid::nil()));
        assert_eq!(chosen.subtitle_track, None);
        assert_eq!(choose(&tracks, &[], &german).subtitle_track, Some(2));
        let forced = choose(&tracks, &[], &preference(&[], SubtitleMode::Forced, &[]));
        assert_eq!(forced.subtitle_track, Some(3));
    }

    #[test]
    fn always_without_languages_uses_the_spoken_language() {
        let tracks = file(json!([
            {"index":1,"codec_type":"audio","codec_name":"aac","tags":{"language":"ger"}},
            {"index":2,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"ger","title":"SDH"}},
            {"index":3,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"ger"}}
        ]));
        let mut always = preference(&[], SubtitleMode::Always, &[]);
        assert_eq!(choose(&tracks, &[], &always).subtitle_track, Some(3));
        always.hearing_impaired = true;
        assert_eq!(choose(&tracks, &[], &always).subtitle_track, Some(2));
    }
}
