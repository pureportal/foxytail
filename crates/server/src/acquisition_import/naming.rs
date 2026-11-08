use crate::{
    integrations::indexer::release_name::{
        ReleaseAudio, ReleaseCodec, ReleaseHdr, ReleaseSource, ReleaseTraits,
    },
    naming::template::{Token, Values},
};
use serde_json::Value;
use std::path::Path;

pub(crate) struct TitleIdentity {
    pub title: String,
    pub year: Option<u64>,
    pub tmdb: Option<String>,
    pub imdb: Option<String>,
}

pub(super) fn clean(value: &str) -> String {
    let mut output = String::with_capacity(value.len());
    let mut characters = value.chars().peekable();
    while let Some(character) = characters.next() {
        match character {
            ':' => {
                if characters.peek() == Some(&' ') {
                    characters.next();
                    output.push_str(" - ");
                } else {
                    output.push('-');
                }
            }
            '/' | '\\' => output.push('-'),
            '*' | '?' | '"' | '<' | '>' | '|' => {}
            character if character.is_control() => {}
            character => output.push(character),
        }
    }
    let collapsed = output.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut trimmed = collapsed.trim_matches(['.', ' ']).to_owned();
    if trimmed.len() > 160 {
        let mut end = 160;
        while !trimmed.is_char_boundary(end) {
            end -= 1;
        }
        trimmed.truncate(end);
    }
    trimmed.trim_end_matches(['.', ' ']).to_owned()
}

#[derive(Debug, Default, PartialEq)]
pub(crate) struct FileQuality {
    pub source: Option<&'static str>,
    pub resolution: Option<u16>,
    pub edition: Option<String>,
    pub hdr: ReleaseHdr,
    pub codec: Option<&'static str>,
    pub audio: Option<&'static str>,
    pub channels: Option<String>,
    pub service: Option<String>,
    pub group: Option<String>,
}

fn stream<'a>(probe: &'a Value, kind: &str) -> Option<&'a Value> {
    let streams = probe["streams"].as_array()?;
    let matching = || {
        streams.iter().filter(|stream| {
            stream["codec_type"] == kind && stream["disposition"]["attached_pic"] != 1
        })
    };
    matching()
        .find(|stream| stream["disposition"]["default"] == 1)
        .or_else(|| matching().next())
}

fn probed_resolution(video: &Value) -> Option<u16> {
    let width = video["width"].as_u64()?;
    let height = video["height"].as_u64().unwrap_or(0);
    Some(match (width, height) {
        (w, h) if w >= 3200 || h >= 1800 => 2160,
        (w, h) if w >= 1800 || h >= 1000 => 1080,
        (w, h) if w >= 1200 || h >= 700 => 720,
        (w, h) if w >= 900 || h >= 570 => 576,
        _ => 480,
    })
}

fn probed_codec(video: &Value) -> Option<ReleaseCodec> {
    match video["codec_name"].as_str()? {
        "hevc" => Some(ReleaseCodec::Hevc),
        "h264" => Some(ReleaseCodec::Avc),
        "av1" => Some(ReleaseCodec::Av1),
        "vc1" => Some(ReleaseCodec::Vc1),
        "mpeg2video" => Some(ReleaseCodec::Mpeg2),
        _ => None,
    }
}

fn probed_hdr(video: &Value) -> ReleaseHdr {
    let vision = video["side_data_list"].as_array().is_some_and(|items| {
        items
            .iter()
            .any(|item| item["side_data_type"] == "DOVI configuration record")
    });
    let transfer = video["color_transfer"].as_str().unwrap_or("");
    match (vision, transfer) {
        (true, "smpte2084") => ReleaseHdr::DolbyVisionHdr,
        (true, _) => ReleaseHdr::DolbyVision,
        (false, "smpte2084") => ReleaseHdr::Hdr10,
        (false, "arib-std-b67") => ReleaseHdr::Hlg,
        _ => ReleaseHdr::Sdr,
    }
}

fn probed_audio(audio: &Value) -> Option<ReleaseAudio> {
    let profile = audio["profile"].as_str().unwrap_or("");
    let atmos = profile.contains("Atmos");
    Some(match audio["codec_name"].as_str()? {
        "truehd" if atmos => ReleaseAudio::TrueHdAtmos,
        "truehd" => ReleaseAudio::TrueHd,
        "eac3" if atmos => ReleaseAudio::EAc3Atmos,
        "eac3" => ReleaseAudio::EAc3,
        "ac3" => ReleaseAudio::Ac3,
        "dts" if profile.contains("DTS:X") => ReleaseAudio::DtsX,
        "dts" if profile.contains("MA") => ReleaseAudio::DtsHdMa,
        "dts" if profile.contains("HD") => ReleaseAudio::DtsHd,
        "dts" => ReleaseAudio::Dts,
        "flac" => ReleaseAudio::Flac,
        "opus" => ReleaseAudio::Opus,
        "aac" => ReleaseAudio::Aac,
        "mp3" => ReleaseAudio::Mp3,
        codec if codec.starts_with("pcm_") => ReleaseAudio::Lpcm,
        _ => return None,
    })
}

fn codec_label(codec: ReleaseCodec, source: ReleaseSource) -> Option<&'static str> {
    match (codec, source) {
        (ReleaseCodec::Avc, ReleaseSource::WebDl) => Some("h264"),
        (ReleaseCodec::Hevc, ReleaseSource::WebDl) => Some("h265"),
        _ => codec.label(),
    }
}

fn channel_layout(audio: &Value) -> Option<String> {
    match audio["channels"].as_u64()? {
        8 => Some("7.1".into()),
        6 => Some("5.1".into()),
        2 => Some("2.0".into()),
        1 => Some("1.0".into()),
        _ => None,
    }
}

impl FileQuality {
    pub fn describe(traits: &ReleaseTraits, probe: &Value) -> Self {
        let video = stream(probe, "video");
        let audio = stream(probe, "audio");
        let probed = video.map_or(ReleaseHdr::Sdr, probed_hdr);
        let hdr = if probed == ReleaseHdr::Sdr || traits.hdr != ReleaseHdr::Sdr {
            traits.hdr
        } else {
            probed
        };
        let codec = if traits.codec == ReleaseCodec::Unknown {
            video.and_then(probed_codec).unwrap_or_default()
        } else {
            traits.codec
        };
        let codec = video
            .and_then(probed_codec)
            .filter(|actual| *actual != codec)
            .unwrap_or(codec);
        Self {
            source: traits.source.label(),
            resolution: video.and_then(probed_resolution).or(traits.resolution),
            edition: traits.edition.clone(),
            hdr,
            codec: codec_label(codec, traits.source),
            audio: audio
                .and_then(probed_audio)
                .or(Some(traits.audio).filter(|value| *value != ReleaseAudio::Unknown))
                .and_then(ReleaseAudio::label),
            channels: audio
                .and_then(channel_layout)
                .or_else(|| traits.channels.clone()),
            service: traits.service.clone(),
            group: traits.group.clone(),
        }
    }

    fn label(&self) -> Option<String> {
        match (self.source, self.resolution) {
            (Some(source), Some(resolution)) => Some(format!("{source}-{resolution}p")),
            (Some(source), None) => Some(source.to_owned()),
            (None, Some(resolution)) => Some(format!("{resolution}p")),
            (None, None) => None,
        }
    }
}

fn episode_marker(episodes: &[(u32, u32, Option<String>)], absolute: bool) -> Option<String> {
    let (season, first, _) = episodes.first()?;
    let mut marker = if absolute {
        format!("E{first:03}")
    } else {
        format!("S{season:02}E{first:02}")
    };
    for (_, number, _) in episodes.iter().skip(1) {
        if absolute {
            marker.push_str(&format!("-E{number:03}"));
        } else {
            marker.push_str(&format!("-E{number:02}"));
        }
    }
    Some(marker)
}

fn episode_titles(episodes: &[(u32, u32, Option<String>)]) -> Option<String> {
    let titles = episodes
        .iter()
        .filter_map(|(_, _, title)| title.as_deref())
        .map(clean)
        .filter(|title| !title.is_empty())
        .collect::<Vec<_>>();
    if titles.is_empty() {
        return None;
    }
    let mut joined = titles.join(" + ");
    if joined.len() > 100 {
        let mut end = 100;
        while !joined.is_char_boundary(end) {
            end -= 1;
        }
        joined.truncate(end);
    }
    Some(joined.trim_end().to_owned())
}

pub(crate) fn values(
    identity: &TitleIdentity,
    quality: &FileQuality,
    episodes: &[(u32, u32, Option<String>)],
    absolute: bool,
) -> Values {
    let mut values = Values::default();
    let owned = |value: Option<&str>| value.map(str::to_owned);
    values.set(Token::Title, Some(clean(&identity.title)));
    values.set(Token::Year, identity.year.map(|year| year.to_string()));
    values.set(Token::Tmdb, identity.tmdb.as_deref().map(clean));
    values.set(Token::Imdb, identity.imdb.as_deref().map(clean));
    values.set(Token::Quality, quality.label());
    values.set(Token::Source, owned(quality.source));
    values.set(
        Token::Resolution,
        quality.resolution.map(|value| format!("{value}p")),
    );
    values.set(Token::Edition, quality.edition.as_deref().map(clean));
    values.set(Token::Hdr, owned(quality.hdr.label()));
    values.set(Token::HdrShort, owned(quality.hdr.movie_label()));
    values.set(Token::Codec, owned(quality.codec));
    values.set(Token::Audio, owned(quality.audio));
    values.set(Token::Channels, quality.channels.clone());
    values.set(Token::Service, quality.service.as_deref().map(clean));
    values.set(Token::Group, quality.group.as_deref().map(clean));
    if !absolute && let Some((season, _, _)) = episodes.first() {
        values.set_numbers(Token::Season, vec![*season]);
    }
    values.set_numbers(
        Token::Episode,
        episodes.iter().map(|(_, number, _)| *number).collect(),
    );
    values.set(Token::Episodes, episode_marker(episodes, absolute));
    values.set(Token::EpisodeTitle, episode_titles(episodes));
    values
}

pub(super) fn sidecar_file(
    media_source: &Path,
    sidecar: &Path,
    media_destination: &Path,
) -> Option<String> {
    let source_stem = media_source.file_stem()?.to_str()?;
    let name = sidecar.file_name()?.to_str()?;
    let suffix = name.strip_prefix(source_stem)?;
    let stem = media_destination.file_stem()?.to_str()?;
    Some(format!("{stem}{suffix}"))
}

pub(super) async fn existing_folder(root: &Path, tmdb: &str) -> std::io::Result<Option<String>> {
    let marker = format!("[tmdbid={tmdb}]");
    let mut entries = tokio::fs::read_dir(root).await?;
    while let Some(entry) = entries.next_entry().await? {
        if let Some(name) = entry.file_name().to_str()
            && name.contains(&marker)
            && entry.file_type().await?.is_dir()
        {
            return Ok(Some(name.to_owned()));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::release_name::parse;
    use crate::naming::Scheme;
    use serde_json::json;

    fn movie_file(identity: &TitleIdentity, quality: &FileQuality, extension: &str) -> String {
        Scheme::standard("movie")
            .file
            .file(&values(identity, quality, &[], false), extension)
    }

    fn episode_file(
        identity: &TitleIdentity,
        episodes: &[(u32, u32, Option<String>)],
        quality: &FileQuality,
        extension: &str,
        absolute: bool,
    ) -> String {
        Scheme::standard("series")
            .file
            .file(&values(identity, quality, episodes, absolute), extension)
    }

    fn folder(identity: &TitleIdentity) -> String {
        Scheme::standard("movie").folder.folder(&values(
            identity,
            &FileQuality::default(),
            &[],
            false,
        ))
    }

    fn identity(title: &str, year: u64) -> TitleIdentity {
        TitleIdentity {
            title: title.into(),
            year: Some(year),
            tmdb: Some("1212763".into()),
            imdb: Some("tt31170389".into()),
        }
    }

    #[test]
    fn matches_the_existing_movie_library_layout() {
        let identity = identity("Evil Dead Burn", 2026);
        assert_eq!(
            folder(&identity),
            "Evil Dead Burn (2026) [tmdbid=1212763] [imdbid=tt31170389]"
        );
        let traits = parse("Evil.Dead.Burn.2026.1080p.BluRay.DDP5.1.x265-BONE");
        let probe = json!({"streams":[
            {"codec_type":"video","codec_name":"hevc","width":1920,"height":804},
            {"codec_type":"audio","codec_name":"eac3","channels":6}
        ]});
        assert_eq!(
            movie_file(&identity, &FileQuality::describe(&traits, &probe), "mkv"),
            "Evil Dead Burn (2026) [tmdbid=1212763] [imdbid=tt31170389] - Bluray-1080p - x265 EAC3-BONE.mkv"
        );
    }

    #[test]
    fn marks_hdr_from_the_file_and_never_invents_quality() {
        let identity = identity("Alita: Battle Angel", 2019);
        let probe = json!({"streams":[
            {"codec_type":"video","codec_name":"hevc","width":3840,"height":1608,"color_transfer":"smpte2084"},
            {"codec_type":"audio","codec_name":"truehd","profile":"Dolby TrueHD + Dolby Atmos","channels":8}
        ]});
        let quality = FileQuality::describe(&parse("Alita.2019.2160p.UHD.BluRay.x265"), &probe);
        assert_eq!(
            movie_file(&identity, &quality, "mkv"),
            "Alita - Battle Angel (2019) [tmdbid=1212763] [imdbid=tt31170389] - Bluray-2160p - HDR - x265 TrueHD Atmos.mkv"
        );
        assert_eq!(
            movie_file(&identity, &FileQuality::default(), "mkv"),
            "Alita - Battle Angel (2019) [tmdbid=1212763] [imdbid=tt31170389].mkv"
        );
    }

    #[test]
    fn places_editions_like_the_existing_movie_library() {
        let identity = identity("Alien", 1979);
        let quality = FileQuality::describe(
            &parse("Alien.1979.Extended.2160p.BluRay.HDR.x265-GRP"),
            &json!({"streams":[
                {"codec_type":"video","codec_name":"av1","width":3840,"height":2160,"color_transfer":"smpte2084"},
                {"codec_type":"audio","codec_name":"eac3","channels":6}
            ]}),
        );
        assert_eq!(
            movie_file(&identity, &quality, "mkv"),
            "Alien (1979) [tmdbid=1212763] [imdbid=tt31170389] - Bluray-2160p - Extended HDR - AV1 EAC3-GRP.mkv"
        );
    }

    #[test]
    fn matches_the_existing_series_library_layout() {
        let identity = identity("American Dad!", 2005);
        let probe = json!({"streams":[
            {"codec_type":"video","codec_name":"h264","width":1920,"height":1080},
            {"codec_type":"audio","codec_name":"aac","channels":2}
        ]});
        let quality = FileQuality::describe(
            &parse("American.Dad.S01E01.1080p.DSNP.WEB-DL.AAC2.0.H.264-OldT"),
            &probe,
        );
        assert_eq!(
            episode_file(
                &identity,
                &[(1, 1, Some("Pilot".into()))],
                &quality,
                "mkv",
                false
            ),
            "American Dad! (2005) - S01E01 - Pilot [DSNP][WEBDL-1080p][AAC 2.0][h264]-OldT.mkv"
        );
        let hdr = FileQuality::describe(
            &parse("Game.of.Thrones.S01E01.2160p.WEB-DL.DV.HDR10+.DDP5.1.H.265-ViDEOTHEK"),
            &json!({"streams":[]}),
        );
        assert_eq!(
            episode_file(
                &identity,
                &[(1, 1, Some("Winter Is Coming".into()))],
                &hdr,
                "mkv",
                false
            ),
            "American Dad! (2005) - S01E01 - Winter Is Coming [WEBDL-2160p][EAC3 5.1][DV HDR10Plus][h265]-ViDEOTHEK.mkv"
        );
        assert_eq!(
            episode_file(
                &identity,
                &[(1, 2, Some("One".into())), (1, 3, Some("Two: Part".into()))],
                &FileQuality::default(),
                "mkv",
                false
            ),
            "American Dad! (2005) - S01E02-E03 - One + Two - Part.mkv"
        );
        assert_eq!(
            episode_file(
                &identity,
                &[(0, 7, None), (0, 8, None)],
                &FileQuality::default(),
                "mkv",
                true
            ),
            "American Dad! (2005) - E007-E008.mkv"
        );
    }

    #[test]
    fn removes_characters_windows_cannot_store() {
        assert_eq!(clean("What If...?"), "What If");
        assert_eq!(
            clean("Face/Off: \"Director's\" Cut*"),
            "Face-Off - Director's Cut"
        );
        assert_eq!(clean("  Spaced   Out.  "), "Spaced Out");
    }

    #[test]
    fn renames_sidecars_with_their_language_suffix() {
        assert_eq!(
            sidecar_file(
                Path::new("/d/Raw.Name.mkv"),
                Path::new("/d/Raw.Name.en.forced.srt"),
                Path::new("/l/Nice Name.mkv")
            )
            .as_deref(),
            Some("Nice Name.en.forced.srt")
        );
        assert_eq!(
            sidecar_file(
                Path::new("/d/A.mkv"),
                Path::new("/d/Other.srt"),
                Path::new("/l/B.mkv")
            ),
            None
        );
    }
}
