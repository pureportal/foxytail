mod absolute;

pub(crate) use absolute::absolute;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseSource {
    #[default]
    Unknown,
    Remux,
    Bluray,
    WebDl,
    WebRip,
    Hdtv,
    Dvd,
    PreRelease,
}

impl ReleaseSource {
    pub(crate) fn label(self) -> Option<&'static str> {
        match self {
            Self::Remux => Some("Remux"),
            Self::Bluray => Some("Bluray"),
            Self::WebDl => Some("WEBDL"),
            Self::WebRip => Some("WEBRip"),
            Self::Hdtv => Some("HDTV"),
            Self::Dvd => Some("DVD"),
            Self::Unknown | Self::PreRelease => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseHdr {
    #[default]
    Sdr,
    Hlg,
    Hdr10,
    Hdr10Plus,
    DolbyVision,
    DolbyVisionHdr,
    DolbyVisionHdr10Plus,
}

impl ReleaseHdr {
    pub(crate) fn label(self) -> Option<&'static str> {
        match self {
            Self::Sdr => None,
            Self::Hlg => Some("HLG"),
            Self::Hdr10 => Some("HDR10"),
            Self::Hdr10Plus => Some("HDR10Plus"),
            Self::DolbyVision => Some("DV"),
            Self::DolbyVisionHdr => Some("DV HDR10"),
            Self::DolbyVisionHdr10Plus => Some("DV HDR10Plus"),
        }
    }

    pub(crate) fn movie_label(self) -> Option<&'static str> {
        match self {
            Self::Sdr => None,
            Self::Hlg => Some("HLG"),
            Self::DolbyVision => Some("DV"),
            Self::Hdr10 | Self::Hdr10Plus | Self::DolbyVisionHdr | Self::DolbyVisionHdr10Plus => {
                Some("HDR")
            }
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseCodec {
    #[default]
    Unknown,
    Av1,
    Hevc,
    Avc,
    Vc1,
    Mpeg2,
}

impl ReleaseCodec {
    pub(crate) fn label(self) -> Option<&'static str> {
        match self {
            Self::Unknown => None,
            Self::Av1 => Some("AV1"),
            Self::Hevc => Some("x265"),
            Self::Avc => Some("x264"),
            Self::Vc1 => Some("VC-1"),
            Self::Mpeg2 => Some("MPEG2"),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseAudio {
    #[default]
    Unknown,
    TrueHdAtmos,
    DtsX,
    TrueHd,
    DtsHdMa,
    Flac,
    Lpcm,
    EAc3Atmos,
    DtsHd,
    EAc3,
    Dts,
    Ac3,
    Opus,
    Aac,
    Mp3,
}

impl ReleaseAudio {
    pub(crate) fn label(self) -> Option<&'static str> {
        match self {
            Self::Unknown => None,
            Self::TrueHdAtmos => Some("TrueHD Atmos"),
            Self::DtsX => Some("DTS-X"),
            Self::TrueHd => Some("TrueHD"),
            Self::DtsHdMa => Some("DTS-HD MA"),
            Self::Flac => Some("FLAC"),
            Self::Lpcm => Some("LPCM"),
            Self::EAc3Atmos => Some("EAC3 Atmos"),
            Self::DtsHd => Some("DTS-HD"),
            Self::EAc3 => Some("EAC3"),
            Self::Dts => Some("DTS"),
            Self::Ac3 => Some("AC3"),
            Self::Opus => Some("Opus"),
            Self::Aac => Some("AAC"),
            Self::Mp3 => Some("MP3"),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(default)]
pub struct ReleaseTraits {
    pub title: String,
    pub year: Option<u16>,
    pub season: Option<u32>,
    pub last_season: Option<u32>,
    pub complete_series: bool,
    pub episodes: Vec<u32>,
    pub resolution: Option<u16>,
    pub source: ReleaseSource,
    pub codec: ReleaseCodec,
    pub hdr: ReleaseHdr,
    pub audio: ReleaseAudio,
    pub channels: Option<String>,
    pub service: Option<String>,
    pub group: Option<String>,
    pub languages: Vec<String>,
    pub includes_original: bool,
    pub subtitled: bool,
    pub edition: Option<String>,
    pub proper: bool,
    pub disc_image: bool,
    pub three_d: bool,
    pub hardcoded: bool,
    pub upscaled: bool,
    pub poor_audio: bool,
    pub uncensored: bool,
}

impl ReleaseTraits {
    pub(crate) fn is_pack(&self) -> bool {
        self.episodes.is_empty() && (self.season.is_some() || self.complete_series)
    }

    pub(crate) fn covers_season(&self, season: u32) -> bool {
        self.complete_series
            || self
                .season
                .is_some_and(|first| (first..=self.last_season.unwrap_or(first)).contains(&season))
    }
}

const SEASON_WORDS: &[&str] = &[
    "season",
    "seasons",
    "staffel",
    "staffeln",
    "saison",
    "temporada",
];

const FORMAT_TOKENS: &[&str] = &[
    "2160p",
    "1080p",
    "1080i",
    "720p",
    "576p",
    "480p",
    "bluray",
    "blurayrip",
    "bdrip",
    "brrip",
    "bdremux",
    "remux",
    "uhdbd",
    "webdl",
    "webrip",
    "hdtv",
    "dvdrip",
    "x264",
    "x265",
    "h264",
    "h265",
    "hevc",
    "av1",
    "hdcam",
    "hdts",
    "telesync",
    "telecine",
    "dvdscr",
];

const DESCRIPTOR_TOKENS: &[&str] = &[
    "4k",
    "uhd",
    "bd",
    "web",
    "dvd",
    "avc",
    "hdr",
    "hdr10",
    "dv",
    "multi",
    "dual",
    "dl",
    "ml",
    "english",
    "german",
    "french",
    "truefrench",
    "italian",
    "spanish",
    "complete",
    "proper",
    "repack",
    "remastered",
    "extended",
    "uncut",
    "unrated",
    "theatrical",
    "criterion",
    "directors",
    "imax",
    "cam",
    "ts",
    "tc",
    "scr",
    "screener",
    "subbed",
    "omu",
    "uncensored",
    "uncen",
    "xxx",
];

const LANGUAGE_BEFORE_YEAR_TOKENS: &[&str] = &[
    "german",
    "french",
    "truefrench",
    "italian",
    "spanish",
    "multi",
    "dual",
    "dl",
    "ml",
];

const AUDIO_TOKEN_PREFIXES: &[&str] = &[
    "ac3", "eac3", "dd", "dts", "truehd", "aac", "flac", "atmos", "opus",
];

const SHORT_LANGUAGE_TOKENS: &[&str] = &[
    "eng", "ger", "deu", "fre", "fra", "ita", "spa", "jpn", "kor", "rus",
];

const LANGUAGES: &[(&str, &[&str])] = &[
    ("en", &["en", "eng", "english"]),
    ("de", &["de", "deu", "ger", "german", "deutsch"]),
    (
        "fr",
        &["fr", "fra", "fre", "french", "truefrench", "vff", "vfq"],
    ),
    ("es", &["es", "spa", "spanish", "castellano", "latino"]),
    ("it", &["it", "ita", "italian"]),
    ("pt", &["pt", "por", "portuguese"]),
    ("ru", &["ru", "rus", "russian"]),
    ("ja", &["ja", "jpn", "japanese"]),
    ("ko", &["ko", "kor", "korean"]),
    (
        "zh",
        &[
            "zh",
            "chi",
            "zho",
            "cn",
            "yue",
            "chinese",
            "mandarin",
            "cantonese",
        ],
    ),
    ("nl", &["nl", "nld", "dut", "dutch"]),
    ("pl", &["pl", "pol", "polish"]),
    ("sv", &["sv", "swe", "swedish"]),
    ("da", &["da", "dan", "danish"]),
    ("no", &["no", "nor", "nob", "nno", "norwegian"]),
    ("fi", &["fi", "fin", "finnish"]),
    ("tr", &["tr", "tur", "turkish"]),
    ("hi", &["hi", "hin", "hindi"]),
    ("ar", &["ar", "ara", "arabic"]),
    ("cs", &["cs", "cze", "ces", "czech"]),
    ("sk", &["sk", "slk", "slovak"]),
    ("hu", &["hu", "hun", "hungarian"]),
    ("ro", &["ro", "rum", "ron", "romanian"]),
    ("el", &["el", "gre", "ell", "greek"]),
    ("he", &["he", "heb", "hebrew"]),
    ("fa", &["fa", "per", "fas", "persian", "farsi"]),
    ("uk", &["uk", "ukr", "ukrainian"]),
    ("th", &["th", "tha", "thai"]),
    ("vi", &["vi", "vie", "vietnamese"]),
    ("id", &["id", "ind", "indonesian"]),
    ("ta", &["ta", "tam", "tamil"]),
    ("te", &["te", "tel", "telugu"]),
    ("ml", &["ml", "mal", "malayalam"]),
    ("kn", &["kn", "kan", "kannada"]),
];

const DUAL_AUDIO_ORIGINAL: &str = "en";

pub(crate) fn marked_original<'a>(
    traits: &ReleaseTraits,
    original_language: Option<&'a str>,
) -> Option<&'a str> {
    original_language
        .filter(|original| traits.includes_original && *original == DUAL_AUDIO_ORIGINAL)
}

pub(crate) fn language_code(value: &str) -> Option<&'static str> {
    let value = value.trim().to_ascii_lowercase();
    let base = value.split([' ', '(', '-', '_']).next().unwrap_or("");
    LANGUAGES
        .iter()
        .find(|(_, names)| names.contains(&base))
        .map(|(code, _)| *code)
}

pub(crate) fn language_codes(value: &str) -> Vec<String> {
    let mut codes = Vec::new();
    for part in value.split([',', ';', '/', '+']) {
        if let Some(code) = language_code(part)
            && !codes.iter().any(|known| known == code)
        {
            codes.push(code.to_owned());
        }
    }
    codes
}

fn tokens(title: &str) -> Vec<String> {
    title
        .split(|c: char| !c.is_alphanumeric())
        .filter(|v| !v.is_empty())
        .map(str::to_lowercase)
        .collect()
}

pub(crate) fn normalized_title(title: &str) -> String {
    title
        .chars()
        .map(|c| match c {
            '&' => " and ".to_owned(),
            c if c.is_alphanumeric() => c.to_lowercase().to_string(),
            '\'' | '’' | '`' => String::new(),
            _ => " ".to_owned(),
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn has(tokens: &[String], word: &str) -> bool {
    tokens.iter().any(|token| token == word)
}

fn has_pair(tokens: &[String], first: &str, second: &str) -> bool {
    tokens.windows(2).any(|v| v[0] == first && v[1] == second)
}

fn episode_marker(token: &str) -> Option<(u32, Vec<u32>)> {
    let rest = token.strip_prefix('s')?;
    let digits = rest.chars().take_while(char::is_ascii_digit).count();
    if digits == 0 || digits > 4 {
        return None;
    }
    let season = rest[..digits].parse().ok()?;
    let mut tail = &rest[digits..];
    let mut episodes = Vec::new();
    while let Some(next) = tail.strip_prefix('e') {
        let digits = next.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 {
            return None;
        }
        episodes.push(next[..digits].parse().ok()?);
        tail = &next[digits..];
    }
    tail.is_empty().then_some((season, episodes))
}

fn cross_marker(token: &str) -> Option<(u32, Vec<u32>)> {
    let (season, episode) = token.split_once('x')?;
    if season.is_empty()
        || season.len() > 2
        || episode.len() < 2
        || episode.len() > 3
        || !season
            .bytes()
            .chain(episode.bytes())
            .all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    Some((season.parse().ok()?, vec![episode.parse().ok()?]))
}

fn bare_season(token: &str) -> Option<u32> {
    let digits = token.strip_prefix('s').unwrap_or(token);
    (!digits.is_empty() && digits.len() <= 3 && digits.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| digits.parse().ok())
        .flatten()
}

fn dashed(raw: &str, left: &str, right: &str) -> bool {
    raw.contains(&format!("{left}-{right}")) || raw.contains(&format!("{left} - {right}"))
}

fn last_season(all: &[String], marker: usize, first: u32, raw: &str) -> Option<u32> {
    let next = all.get(marker + 1)?;
    let last = bare_season(next).filter(|last| *last > first && *last - first < 100)?;
    (next.starts_with('s') || dashed(raw, &all[marker], next)).then_some(last)
}

fn ordinal_season(token: &str) -> Option<u32> {
    let digits = token
        .strip_suffix("st")
        .or_else(|| token.strip_suffix("nd"))
        .or_else(|| token.strip_suffix("rd"))
        .or_else(|| token.strip_suffix("th"))?;
    bare_season(digits).filter(|_| !digits.starts_with('s'))
}

fn season_word(all: &[String], raw: &str) -> Option<(usize, u32, Option<u32>)> {
    (1..all.len()).find_map(|index| {
        if !SEASON_WORDS.contains(&all[index].as_str()) {
            return None;
        }
        if let Some(first) = ordinal_season(&all[index - 1]) {
            return Some((index - 1, first, None));
        }
        all.get(index + 1)?;
        let number = &all[index + 1];
        let first = bare_season(number).filter(|_| !number.starts_with('s'))?;
        let last = all
            .get(index + 2)
            .filter(|next| dashed(raw, number, next))
            .and_then(|next| next.parse::<u32>().ok())
            .filter(|last| *last > first && *last - first < 100);
        Some((index, first, last))
    })
}

fn expand_episode_range(episodes: &mut Vec<u32>, all: &[String], marker: usize, raw: &str) {
    let Some(next) = all.get(marker + 1) else {
        return;
    };
    let Some(&first) = episodes.first().filter(|_| episodes.len() == 1) else {
        return;
    };
    let joined = dashed(raw, &all[marker], next);
    let named = next
        .strip_prefix('e')
        .and_then(|value| value.parse::<u32>().ok());
    let bare = (joined && (2..=3).contains(&next.len()))
        .then(|| next.parse::<u32>().ok())
        .flatten();
    let Some(last) = named.or(bare).filter(|last| *last > first) else {
        return;
    };
    if joined && last - first < 100 {
        episodes.extend(first + 1..=last);
    } else if named.is_some() {
        episodes.push(last);
    }
}

fn release_year(token: &str) -> Option<u16> {
    (token.len() == 4)
        .then(|| token.parse::<u16>().ok())
        .flatten()
        .filter(|year| (1900..=2100).contains(year))
}

fn trailing_group(title: &str) -> Option<String> {
    let trimmed = title.trim_end_matches([')', ']', ' ']);
    let trimmed = trimmed
        .strip_suffix(".mkv")
        .or_else(|| trimmed.strip_suffix(".mp4"))
        .unwrap_or(trimmed);
    let (_, candidate) = trimmed.rsplit_once('-')?;
    let candidate = candidate.trim();
    let lower = candidate.to_ascii_lowercase();
    (!candidate.is_empty()
        && candidate.len() <= 32
        && candidate.chars().all(|c| c.is_ascii_alphanumeric())
        && !matches!(lower.as_str(), "dl" | "rip" | "hd" | "ray"))
    .then(|| candidate.to_owned())
}

fn resolution(tokens: &[String]) -> Option<u16> {
    for (word, value) in [
        ("2160p", 2160),
        ("1080p", 1080),
        ("1080i", 1080),
        ("720p", 720),
        ("576p", 576),
        ("480p", 480),
        ("4k", 2160),
        ("uhd", 2160),
    ] {
        if has(tokens, word) {
            return Some(value);
        }
    }
    None
}

fn source(tokens: &[String]) -> ReleaseSource {
    let any = |words: &[&str]| words.iter().any(|word| has(tokens, word));
    if any(&[
        "cam",
        "hdcam",
        "camrip",
        "ts",
        "hdts",
        "telesync",
        "tc",
        "hdtc",
        "telecine",
        "scr",
        "screener",
        "dvdscr",
        "workprint",
        "r5",
    ]) {
        ReleaseSource::PreRelease
    } else if any(&["remux", "bdremux"]) {
        ReleaseSource::Remux
    } else if any(&["bluray", "blurayrip", "bdrip", "brrip", "uhdbd"])
        || has_pair(tokens, "blu", "ray")
    {
        ReleaseSource::Bluray
    } else if any(&["webrip"]) || has_pair(tokens, "web", "rip") {
        ReleaseSource::WebRip
    } else if any(&["webdl", "web"]) {
        ReleaseSource::WebDl
    } else if any(&["hdtv", "pdtv", "dsr"]) {
        ReleaseSource::Hdtv
    } else if any(&["dvdrip", "dvd", "dvd5", "dvd9"]) {
        ReleaseSource::Dvd
    } else {
        ReleaseSource::Unknown
    }
}

fn codec(tokens: &[String]) -> ReleaseCodec {
    let any = |words: &[&str]| words.iter().any(|word| has(tokens, word));
    if any(&["av1"]) {
        ReleaseCodec::Av1
    } else if any(&["x265", "h265", "hevc"])
        || has_pair(tokens, "h", "265")
        || has_pair(tokens, "x", "265")
    {
        ReleaseCodec::Hevc
    } else if any(&["x264", "h264", "avc"])
        || has_pair(tokens, "h", "264")
        || has_pair(tokens, "x", "264")
    {
        ReleaseCodec::Avc
    } else if any(&["vc1"]) || has_pair(tokens, "vc", "1") {
        ReleaseCodec::Vc1
    } else if any(&["mpeg2"]) {
        ReleaseCodec::Mpeg2
    } else {
        ReleaseCodec::Unknown
    }
}

fn hdr(tokens: &[String], raw: &str) -> ReleaseHdr {
    let vision = has(tokens, "dv")
        || has(tokens, "dovi")
        || has_pair(tokens, "dolby", "vision")
        || has(tokens, "dolbyvision");
    let plus = raw.contains("hdr10+") || has(tokens, "hdr10plus") || has(tokens, "hdr10p");
    let fallback = plus || has(tokens, "hdr") || has(tokens, "hdr10");
    match (vision, plus, fallback) {
        (true, true, _) => ReleaseHdr::DolbyVisionHdr10Plus,
        (true, false, true) => ReleaseHdr::DolbyVisionHdr,
        (true, _, false) => ReleaseHdr::DolbyVision,
        (false, true, _) => ReleaseHdr::Hdr10Plus,
        (false, false, true) => ReleaseHdr::Hdr10,
        _ if has(tokens, "hlg") => ReleaseHdr::Hlg,
        _ => ReleaseHdr::Sdr,
    }
}

fn audio(tokens: &[String], raw: &str) -> ReleaseAudio {
    let any = |words: &[&str]| words.iter().any(|word| has(tokens, word));
    let atmos = has(tokens, "atmos");
    if any(&["truehd"]) || has_pair(tokens, "true", "hd") {
        return if atmos {
            ReleaseAudio::TrueHdAtmos
        } else {
            ReleaseAudio::TrueHd
        };
    }
    if any(&["dtsx"]) || has_pair(tokens, "dts", "x") {
        return ReleaseAudio::DtsX;
    }
    if any(&["dtsma", "dtshdma"])
        || has_pair(tokens, "dts", "ma")
        || (has(tokens, "dts") && has_pair(tokens, "hd", "ma"))
    {
        return ReleaseAudio::DtsHdMa;
    }
    if any(&["dtshd", "dtshdd", "dtshr"]) || has_pair(tokens, "dts", "hd") {
        return ReleaseAudio::DtsHd;
    }
    if any(&["eac3", "eac3d", "ddp", "ddplus", "dd+"]) || raw.contains("dd+") || raw.contains("ddp")
    {
        return if atmos {
            ReleaseAudio::EAc3Atmos
        } else {
            ReleaseAudio::EAc3
        };
    }
    if atmos {
        return ReleaseAudio::EAc3Atmos;
    }
    if any(&["flac"]) {
        ReleaseAudio::Flac
    } else if any(&["lpcm", "pcm"]) {
        ReleaseAudio::Lpcm
    } else if any(&["dts", "dtsd"]) {
        ReleaseAudio::Dts
    } else if any(&["ac3", "ac3d", "dd", "dd5", "dd51"]) {
        ReleaseAudio::Ac3
    } else if any(&["opus"]) {
        ReleaseAudio::Opus
    } else if any(&["aac"]) {
        ReleaseAudio::Aac
    } else if any(&["mp3"]) {
        ReleaseAudio::Mp3
    } else {
        ReleaseAudio::Unknown
    }
}

fn channels(raw: &str, tokens: &[String]) -> Option<String> {
    for layout in ["7.1", "5.1", "2.0", "1.0"] {
        if raw.contains(layout) {
            return Some(layout.to_owned());
        }
    }
    tokens.iter().find_map(|token| {
        let (codec, layout) = token.split_at_checked(token.len().checked_sub(2)?)?;
        let audio = matches!(
            codec,
            "dd" | "ddp" | "eac3" | "ac3" | "aac" | "dts" | "truehd" | "flac" | "opus"
        );
        match layout {
            "71" if audio => Some("7.1".to_owned()),
            "51" if audio => Some("5.1".to_owned()),
            "20" if audio => Some("2.0".to_owned()),
            _ => None,
        }
    })
}

fn service(tokens: &[String]) -> Option<String> {
    for (word, label) in [
        ("amzn", "AMZN"),
        ("nf", "NF"),
        ("netflix", "NF"),
        ("dsnp", "DSNP"),
        ("hmax", "HMAX"),
        ("max", "MAX"),
        ("atvp", "ATVP"),
        ("atv", "ATVP"),
        ("hulu", "HULU"),
        ("pcok", "PCOK"),
        ("pmtp", "PMTP"),
    ] {
        if has(tokens, word) {
            return Some(label.to_owned());
        }
    }
    (has(tokens, "ma") && !has(tokens, "dts")).then(|| "MA".to_owned())
}

fn title_languages(tokens: &[String]) -> Vec<String> {
    let mut languages = Vec::new();
    let subtitle_marker =
        |token: &String| matches!(token.as_str(), "subbed" | "subs" | "sub" | "omu");
    for (index, token) in tokens.iter().enumerate() {
        if token.len() < 5 && !SHORT_LANGUAGE_TOKENS.contains(&token.as_str()) {
            continue;
        }
        if tokens.get(index + 1).is_some_and(subtitle_marker)
            || index
                .checked_sub(1)
                .is_some_and(|previous| subtitle_marker(&tokens[previous]))
        {
            continue;
        }
        if let Some(code) = language_code(token)
            && !languages.iter().any(|known| known == code)
        {
            languages.push(code.to_owned());
        }
    }
    languages
}

fn describes_audio(token: &str) -> bool {
    token.bytes().all(|byte| byte.is_ascii_digit())
        || AUDIO_TOKEN_PREFIXES
            .iter()
            .any(|prefix| token.starts_with(prefix))
}

fn includes_original(tokens: &[String]) -> bool {
    has(tokens, "dual")
        || has(tokens, "ml")
        || has(tokens, "multi")
        || tokens
            .iter()
            .enumerate()
            .any(|(index, token)| token == "dl" && (index == 0 || tokens[index - 1] != "web"))
}

fn edition(tokens: &[String]) -> Option<String> {
    for (word, label) in [
        ("extended", "Extended"),
        ("uncut", "Uncut"),
        ("unrated", "Unrated"),
        ("theatrical", "Theatrical"),
        ("imax", "IMAX"),
        ("criterion", "Criterion"),
    ] {
        if has(tokens, word) {
            return Some(label.to_owned());
        }
    }
    has_pair(tokens, "directors", "cut").then(|| "Directors Cut".to_owned())
}

fn without_leading_group(raw_title: &str) -> &str {
    let trimmed = raw_title.trim_start();
    trimmed
        .strip_prefix('[')
        .and_then(|rest| rest.split_once(']'))
        .map_or(trimmed, |(_, rest)| {
            rest.trim_start_matches([' ', '.', '_', '-'])
        })
}

pub(crate) fn parse(raw_title: &str) -> ReleaseTraits {
    let raw_title = without_leading_group(raw_title);
    let raw = raw_title.to_ascii_lowercase();
    let all = tokens(raw_title);
    let mut season = None;
    let mut episodes = Vec::new();
    let mut boundary = all.len();
    let mut marker = None;
    let mut final_season = None;
    for (index, token) in all.iter().enumerate() {
        if let Some((found, numbers)) = episode_marker(token).or_else(|| cross_marker(token)) {
            season = Some(found);
            episodes = numbers;
            boundary = index;
            marker = Some(index);
            if episodes.is_empty() {
                if let Some(episode) = all
                    .get(index + 1)
                    .and_then(|next| next.strip_prefix('e'))
                    .and_then(|digits| digits.parse::<u32>().ok())
                {
                    episodes.push(episode);
                    marker = Some(index + 1);
                    expand_episode_range(&mut episodes, &all, index + 1, &raw);
                } else {
                    final_season = last_season(&all, index, found, &raw);
                }
            } else {
                expand_episode_range(&mut episodes, &all, index, &raw);
            }
            break;
        }
    }
    if marker.is_none()
        && let Some((index, found, last)) = season_word(&all, &raw)
    {
        season = Some(found);
        final_season = last;
        boundary = index;
        marker = Some(index);
    }
    let is_descriptor = |token: &String| {
        DESCRIPTOR_TOKENS.contains(&token.as_str())
            || (token.len() >= 5 && language_code(token).is_some())
    };
    let is_format = |token: &String| FORMAT_TOKENS.contains(&token.as_str());
    let format = all
        .iter()
        .enumerate()
        .skip(1)
        .find(|(_, token)| is_format(token))
        .map_or(all.len(), |(index, _)| index);
    boundary = boundary.min(format);
    let year_index = (1..boundary)
        .rev()
        .find(|index| release_year(&all[*index]).is_some());
    let year = year_index
        .and_then(|index| release_year(&all[index]))
        .or_else(|| all.iter().skip(1).find_map(|token| release_year(token)));
    let title_end = match year_index {
        Some(index) => (1..index)
            .rev()
            .take_while(|position| LANGUAGE_BEFORE_YEAR_TOKENS.contains(&all[*position].as_str()))
            .last()
            .unwrap_or(index),
        None => (1..boundary)
            .find(|index| is_descriptor(&all[*index]))
            .unwrap_or(boundary),
    };
    let tail = &all[title_end.min(all.len())..];
    let details_start = match marker {
        Some(marker) => {
            let first_format = (marker + 1..all.len())
                .find(|index| is_format(&all[*index]))
                .unwrap_or(all.len());
            (marker + 1..first_format)
                .rev()
                .take_while(|index| is_descriptor(&all[*index]) || describes_audio(&all[*index]))
                .last()
                .unwrap_or(first_format)
        }
        None => (title_end..all.len())
            .find(|index| is_descriptor(&all[*index]) || is_format(&all[*index]))
            .unwrap_or(all.len()),
    };
    let details = &all[details_start..];
    let encoded = [
        "x264", "x265", "h264", "h265", "av1", "remux", "bdremux", "bdrip", "brrip",
    ]
    .iter()
    .any(|word| has(tail, word))
        || has_pair(tail, "h", "264")
        || has_pair(tail, "h", "265");
    let complete = has(details, "complete") || has(tail, "complete");
    let source = source(tail);
    let disc_image = has(tail, "iso")
        || [
            "bd25", "bd50", "bd66", "bd100", "bd5", "bd9", "dvdr", "dvd5", "dvd9",
        ]
        .iter()
        .any(|word| has(tail, word))
        || (has(tail, "complete") && !encoded && (has(tail, "bluray") || has(tail, "uhd")));
    let resolution = resolution(tail).or_else(|| {
        (!disc_image
            && matches!(
                source,
                ReleaseSource::Bluray
                    | ReleaseSource::WebDl
                    | ReleaseSource::WebRip
                    | ReleaseSource::Hdtv
                    | ReleaseSource::Dvd
            ))
        .then_some(480)
    });
    let mut hdr = hdr(tail, &raw);
    if hdr == ReleaseHdr::Sdr
        && resolution == Some(2160)
        && matches!(source, ReleaseSource::Bluray | ReleaseSource::Remux)
        && !has(tail, "sdr")
    {
        hdr = ReleaseHdr::Hdr10;
    }
    let title_words = match all[..title_end].split_last() {
        Some((last, rest)) if last == "the" && complete && !rest.is_empty() => rest,
        _ => &all[..title_end],
    };
    ReleaseTraits {
        title: title_words.join(" "),
        year,
        season,
        last_season: final_season,
        complete_series: season.is_none() && complete,
        episodes,
        resolution,
        source,
        codec: codec(tail),
        hdr,
        audio: audio(tail, &raw),
        channels: channels(&raw, tail),
        service: service(tail),
        group: trailing_group(raw_title),
        languages: title_languages(details),
        includes_original: includes_original(details),
        subtitled: has(details, "subbed") || has(details, "omu"),
        edition: edition(details),
        proper: has(tail, "proper") || has(tail, "repack") || has(tail, "rerip"),
        disc_image,
        three_d: has(tail, "3d") || has(tail, "hsbs") || has(tail, "hou"),
        hardcoded: has(tail, "hc")
            || has(tail, "hcsub")
            || has(tail, "hardsub")
            || has(tail, "korsub"),
        upscaled: has(tail, "upscaled") || has(tail, "upscale") || has(tail, "ai"),
        poor_audio: has(tail, "ld") || has(tail, "md") || has(tail, "line") || has(tail, "mic"),
        uncensored: has(&all, "uncensored") || has(&all, "uncen"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_scene_conventions_for_untagged_resolution_hdr_and_disc_structures() {
        assert_eq!(
            parse("Dune.Part.Two.2024.German.BDRip.x264-DETAiLS").resolution,
            Some(480)
        );
        assert_eq!(parse("Movie.2020.x264-GRP").resolution, None);
        assert_eq!(
            parse("Suzume.2022.2160p.UHD.BluRay.x265-LWRTD").hdr,
            ReleaseHdr::Hdr10
        );
        assert_eq!(
            parse("Movie.2020.2160p.UHD.BluRay.SDR.x265-GRP").hdr,
            ReleaseHdr::Sdr
        );
        assert_eq!(parse("Movie.2020.2160p.WEB.H265-GRP").hdr, ReleaseHdr::Sdr);
        assert!(parse("Das.Boot.1981.MULTi.PAL.DVDR-Ltu").disc_image);
        assert!(parse("Night.of.the.Living.Dead.1968.German.1080p.BD5.x264-RedRay").disc_image);
        assert!(!parse("Movie.2020.1080p.BluRay.x264-GRP").disc_image);
    }

    #[test]
    fn reads_movie_remux_with_dual_language_audio() {
        let parsed =
            parse("Evil.Dead.Burn.2026.German.DTSHD.DL.2160p.UHD.BluRay.DV.HDR.HEVC.Remux-NIMA4K");
        assert_eq!(parsed.title, "evil dead burn");
        assert_eq!(parsed.year, Some(2026));
        assert_eq!(parsed.resolution, Some(2160));
        assert_eq!(parsed.source, ReleaseSource::Remux);
        assert_eq!(parsed.codec, ReleaseCodec::Hevc);
        assert_eq!(parsed.hdr, ReleaseHdr::DolbyVisionHdr);
        assert_eq!(parsed.audio, ReleaseAudio::DtsHd);
        assert_eq!(parsed.group.as_deref(), Some("NIMA4K"));
        assert_eq!(parsed.languages, vec!["de"]);
    }

    #[test]
    fn reads_web_release_with_service_and_atmos() {
        let parsed = parse("Evil.Dead.Burn.2026.2160p.WEB-DL.DDP5.1.Atmos.DV.H.265-JustKidding");
        assert_eq!(parsed.source, ReleaseSource::WebDl);
        assert_eq!(parsed.audio, ReleaseAudio::EAc3Atmos);
        assert_eq!(parsed.channels.as_deref(), Some("5.1"));
        assert_eq!(parsed.hdr, ReleaseHdr::DolbyVision);
        assert_eq!(parsed.codec, ReleaseCodec::Hevc);
        assert_eq!(parsed.group.as_deref(), Some("JustKidding"));
    }

    #[test]
    fn reads_spaced_title_with_parenthesised_details() {
        let parsed =
            parse("Fall 2 - Deadpoint (2026) (1080p MA WEB-DL H264 SDR DDP 5.1 English - HONE)");
        assert_eq!(parsed.title, "fall 2 deadpoint");
        assert_eq!(parsed.year, Some(2026));
        assert_eq!(parsed.resolution, Some(1080));
        assert_eq!(parsed.codec, ReleaseCodec::Avc);
        assert_eq!(parsed.service.as_deref(), Some("MA"));
        assert_eq!(parsed.group.as_deref(), Some("HONE"));
    }

    #[test]
    fn reads_episode_and_season_pack_markers() {
        let episode = parse(
            "Andor.2022.S01E10.MULTi.2160p.DSNP.WEB-DL.DV.HDR10+.DDP.5.1.Atmos.H265-HeavyWeight",
        );
        assert_eq!(episode.title, "andor");
        assert_eq!(episode.year, Some(2022));
        assert_eq!(episode.season, Some(1));
        assert_eq!(episode.episodes, vec![10]);
        assert_eq!(episode.hdr, ReleaseHdr::DolbyVisionHdr10Plus);
        assert_eq!(episode.service.as_deref(), Some("DSNP"));
        let pack = parse("Andor.2022.S01.German.DL.EAC3.1080p.WEB.HEVC-TSiNT");
        assert_eq!(pack.season, Some(1));
        assert!(pack.episodes.is_empty());
        let double = parse("Show.Name.S02E03E04.1080p.WEB-DL.x264-GRP");
        assert_eq!(double.episodes, vec![3, 4]);
    }

    #[test]
    fn reads_every_pack_and_range_convention() {
        assert_eq!(
            parse("Show.Name.S01E01-E03.1080p.WEB-DL.x264-GRP").episodes,
            vec![1, 2, 3]
        );
        assert_eq!(
            parse("Show.Name.S01E01-03.1080p.WEB-DL.x264-GRP").episodes,
            vec![1, 2, 3]
        );
        assert_eq!(
            parse("Show.Name.S01E01.10.Things.1080p.WEB-DL.x264-GRP").episodes,
            vec![1]
        );
        let cross = parse("Show.Name.2x05.720p.HDTV.x264-GRP");
        assert_eq!(cross.title, "show name");
        assert_eq!((cross.season, cross.episodes), (Some(2), vec![5]));
        assert_eq!(parse("Show.Name.1920x1080.WEB.x264-GRP").season, None);
        for (name, first, last) in [
            ("Show.Name.S01-S03.1080p.WEB-DL.x265-GRP", 1, Some(3)),
            (
                "Show.Name.S01-03.German.DL.1080p.BluRay.x265-GRP",
                1,
                Some(3),
            ),
            ("Show.Name.S02.S03.1080p.WEB-DL.x265-GRP", 2, Some(3)),
            ("Show Name Season 2 1080p WEB-DL x265-GRP", 2, None),
            ("Show.Name.Seasons.1-5.1080p.BluRay.x265-GRP", 1, Some(5)),
            ("Show.Name.Staffel.3.German.1080p.WEB.x264-GRP", 3, None),
        ] {
            let pack = parse(name);
            assert_eq!(pack.title, "show name", "{name}");
            assert_eq!(pack.season, Some(first), "{name}");
            assert_eq!(pack.last_season, last, "{name}");
            assert!(pack.is_pack(), "{name}");
            assert!(pack.covers_season(first), "{name}");
            assert!(!pack.covers_season(first + 10), "{name}");
        }
        assert_eq!(
            parse("Season.of.the.Witch.2011.1080p.BluRay.x264-GRP").season,
            None
        );
        let series = parse("Show.Name.The.Complete.Series.1080p.BluRay.x265-GRP");
        assert_eq!(series.title, "show name");
        assert!(series.complete_series && series.is_pack() && !series.disc_image);
        assert!(series.covers_season(9));
        assert!(!parse("A.Complete.Unknown.2024.1080p.WEB-DL.H.264-GRP").complete_series);
    }

    #[test]
    fn reads_real_indexer_pack_names() {
        for (name, title, season, resolution, codec) in [
            (
                "Chernobyl.S01.GERMAN.EAC3.DL.1080p.BluRay.x265-ZEGGE",
                "chernobyl",
                1,
                1080,
                ReleaseCodec::Hevc,
            ),
            (
                "Chernobyl.S01.1080p.MAX.WEB-DL.DD+.5.1.x.264-YUTeamHD",
                "chernobyl",
                1,
                1080,
                ReleaseCodec::Avc,
            ),
            (
                "Chernobyl.(2019).S01.(1080p.UHD.BDRip.DV.HDR.DDP5.1.x265).-.Vialle",
                "chernobyl",
                1,
                1080,
                ReleaseCodec::Hevc,
            ),
            (
                "Andor.2022.S02.German.DL.EAC3.1080p.WEB.HEVC-TSiNT",
                "andor",
                2,
                1080,
                ReleaseCodec::Hevc,
            ),
            (
                "Breaking.Bad.2008.S02.GERMAN.DL.2160p.WEB.H265-TSCC",
                "breaking bad",
                2,
                2160,
                ReleaseCodec::Hevc,
            ),
            (
                "[BlackRabbit].Frieren.-.Beyond.Journeys.End.(2023).-.S01.[Bluray-1080p][Opus.2.0][Dual.Audio][AV1]",
                "frieren beyond journeys end",
                1,
                1080,
                ReleaseCodec::Av1,
            ),
            (
                "Sousou.no.Frieren.S2.1080p.x265.10bit",
                "sousou no frieren",
                2,
                1080,
                ReleaseCodec::Hevc,
            ),
            (
                "[Erai-raws].Sousou.no.Frieren.2nd.Season.[1080p.CR.WEBRip.HEVC.AAC][MultiSub]",
                "sousou no frieren",
                2,
                1080,
                ReleaseCodec::Hevc,
            ),
            (
                "[DB] Sousou no Frieren 2nd Season Frieren Season 2 [Dual Audio 10bit BD1080p][HEVC-x265]",
                "sousou no frieren",
                2,
                0,
                ReleaseCodec::Hevc,
            ),
        ] {
            let parsed = parse(name);
            assert_eq!(parsed.title, title, "{name}");
            assert_eq!(parsed.season, Some(season), "{name}");
            assert!(parsed.is_pack(), "{name}");
            if resolution > 0 {
                assert_eq!(parsed.resolution, Some(resolution), "{name}");
            }
            assert_eq!(parsed.codec, codec, "{name}");
            assert!(!parsed.disc_image, "{name}");
        }
        assert_eq!(
            parse("Chernobyl.S01.2160p.BluRayRIP.DTS-HD-MA 5 1-UnKn0wn").source,
            ReleaseSource::Bluray
        );
        let spaced = parse("Chernobyl HBO S01 E05");
        assert_eq!((spaced.season, spaced.episodes.clone()), (Some(1), vec![5]));
        assert!(!spaced.is_pack());
        assert_eq!(
            parse("The Beverly Hillbillies-1x18-Jed Saves Drysdales Marriage").episodes,
            vec![18]
        );
    }

    #[test]
    fn complete_packs_are_not_disc_images_unless_they_are_untouched() {
        assert!(!parse("Show.S01.COMPLETE.1080p.BluRay.x265-GRP").disc_image);
        assert!(!parse("Show.S01.COMPLETE.1080p.BluRay.REMUX.AVC-GRP").disc_image);
        assert!(parse("Show.S01.COMPLETE.BLURAY-GRP").disc_image);
        assert!(parse("Show.S01.COMPLETE.UHD.BLURAY.HEVC.TrueHD-GRP").disc_image);
    }

    #[test]
    fn flags_pre_release_disc_and_wrong_year_titles() {
        assert_eq!(
            parse("Clayface.2026.German.CAM.1080p.x264-LiNEUP").source,
            ReleaseSource::PreRelease
        );
        assert!(parse("Evil.Dead.Burn.2026.MULTi.COMPLETE.BLURAY-AKENATON").disc_image);
        let older = parse("Evil.Dead.1981.REMASTERED.1080p.BluRay.HEVC.x265.5.1-BONE");
        assert_eq!(older.title, "evil dead");
        assert_eq!(older.year, Some(1981));
    }

    #[test]
    fn keeps_numbers_in_titles_that_are_not_release_years() {
        let parsed = parse("2012.2009.1080p.BluRay.x264-GRP");
        assert_eq!(parsed.title, "2012");
        assert_eq!(parsed.year, Some(2009));
        let parsed = parse("Blade.Runner.2049.2017.2160p.UHD.BluRay.x265-GRP");
        assert_eq!(parsed.title, "blade runner 2049");
        assert_eq!(parsed.year, Some(2017));
    }

    #[test]
    fn keeps_descriptor_words_that_belong_to_the_title() {
        let parsed = parse("A.Complete.Unknown.2024.1080p.WEB-DL.DDP5.1.H.264-GRP");
        assert_eq!(parsed.title, "a complete unknown");
        assert_eq!(parsed.year, Some(2024));
        let parsed = parse("The.Web.2020.1080p.BluRay.x265-GRP");
        assert_eq!(parsed.title, "the web");
        let parsed = parse("The.English.Patient.1996.1080p.BluRay.x264-GRP");
        assert_eq!(parsed.title, "the english patient");
        assert!(parsed.languages.is_empty());
        let parsed = parse("Movie.German.2020.1080p.BluRay.x264-GRP");
        assert_eq!(parsed.title, "movie");
        assert_eq!(parsed.languages, vec!["de"]);
    }

    #[test]
    fn adult_tags_end_the_title() {
        let parsed = parse("Paranormal.Activity.A.Hardcore.Parody.XXX.DVDRip.XviD-STARLETS");
        assert_eq!(parsed.title, "paranormal activity a hardcore parody");
        let parsed = parse("xXx.2002.1080p.BluRay.x264-GRP");
        assert_eq!(parsed.title, "xxx");
        assert_eq!(parsed.year, Some(2002));
    }

    #[test]
    fn dual_audio_markers_do_not_confuse_web_dl() {
        assert!(parse("Movie.2020.German.DL.1080p.BluRay.x264-GRP").includes_original);
        assert!(parse("Movie.2020.German.Dubbed.PCM.ML.1080p.BluRay.AVC-GRP").includes_original);
        assert!(parse("Show.S01E01.1080p.HMAX.WEB-DL.DUAL.DDP5.1.H.265-GRP").includes_original);
        assert!(parse("Movie.2020.MULTi.1080p.BluRay.x264-GRP").includes_original);
        assert!(!parse("Movie.2020.1080p.WEB-DL.DDP5.1.H.264-GRP").includes_original);
        assert!(!parse("Movie.2020.German.1080p.WEB-DL.H.264-GRP").includes_original);
    }

    #[test]
    fn dual_language_markers_imply_only_an_english_original() {
        let dual = parse("Movie.2020.German.DL.1080p.BluRay.x264-GRP");
        assert_eq!(marked_original(&dual, Some("en")), Some("en"));
        assert_eq!(marked_original(&dual, Some("fr")), None);
        let german = parse("Movie.2020.German.1080p.BluRay.x264-GRP");
        assert_eq!(marked_original(&german, Some("en")), None);
    }

    #[test]
    fn file_tags_and_provider_codes_share_one_language_code() {
        for (tag, code) in [
            ("nob", "no"),
            ("tha", "th"),
            ("ind", "id"),
            ("mal", "ml"),
            ("rum", "ro"),
            ("per", "fa"),
            ("cn", "zh"),
            ("yue", "zh"),
        ] {
            assert_eq!(language_code(tag), Some(code), "{tag}");
        }
    }

    #[test]
    fn reads_real_indexer_title_conventions() {
        let downscaled = parse("Chernobyl.S01E03.German.DL.1080p.HDR.UHD.BDRip.AV1-WOTT");
        assert_eq!(downscaled.resolution, Some(1080));
        assert_eq!(downscaled.languages, vec!["de"]);
        let scene = parse("Chernobyl.S01E03.GERMAN.AC3D.5.1.DL.1080p.WEB-DL.h264-PRETAiL");
        assert_eq!(scene.audio, ReleaseAudio::Ac3);
        assert_eq!(scene.channels.as_deref(), Some("5.1"));
        let packed = parse("Movie.2020.German.DD51.Dubbed.DL.1080p.BluRay.x264-GRP");
        assert_eq!(packed.audio, ReleaseAudio::Ac3);
        assert_eq!(packed.channels.as_deref(), Some("5.1"));
        let remux = parse("Chernobyl.S01E03.Open.Wide.O.Earth.2160p.DTS-HD.MA.5.1.DV.HEVC.REMUX-X");
        assert_eq!(remux.service, None);
        assert_eq!(remux.audio, ReleaseAudio::DtsHdMa);
        let italian = parse("Night.of.the.Living.Dead.1968.4K.SDR.2160p.BDRemux.Ita.Eng.x265-X");
        assert_eq!(italian.languages, vec!["it", "en"]);
        let edition = parse("Night.of.the.Living.Dead.1990.Theatrical.1080p.BluRay.x265-X");
        assert_eq!(edition.edition.as_deref(), Some("Theatrical"));
        assert_eq!(
            parse("Show.S01E01.1080p.HMAX.WEB-DL.x264-X")
                .service
                .as_deref(),
            Some("HMAX")
        );
    }

    #[test]
    fn subtitled_releases_do_not_claim_the_subtitle_language_as_audio() {
        assert!(
            parse("Sintel.2010.German.Subbed.1080p.WEB.H264-X")
                .languages
                .is_empty()
        );
        assert!(
            parse("Sherlock.Holmes.1954.E39.OmU.German.DVD.Rip.x264-X")
                .languages
                .is_empty()
        );
    }

    #[test]
    fn episode_titles_do_not_claim_languages_or_editions() {
        let parsed = parse("Show.S01E02.The.Italian.Extended.Job.1080p.WEB-DL.H.264-GRP");
        assert!(parsed.languages.is_empty());
        assert_eq!(parsed.edition, None);
    }

    #[test]
    fn normalizes_punctuation_and_language_names() {
        assert_eq!(normalized_title("Bob's Burgers"), "bobs burgers");
        assert_eq!(
            normalized_title("Fast & Furious: Tokyo"),
            "fast and furious tokyo"
        );
        assert_eq!(
            language_codes("English (United States),German (Germany)"),
            vec!["en", "de"]
        );
        assert_eq!(language_code("Klingon"), None);
    }
}
