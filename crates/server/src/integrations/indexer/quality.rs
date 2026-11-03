use super::{
    models::{
        IndexedRelease, PackPreference, Preference, QualityTier, ReleaseAssessment, ReleasePolicy,
        ScoreLine,
    },
    release_name::{ReleaseAudio, ReleaseCodec, ReleaseHdr, ReleaseSource, ReleaseTraits},
};
use serde::Serialize;
use std::collections::BTreeMap;

const LOW_QUALITY_GROUPS: &[&str] = &["yify", "yts", "evo", "mkvcage", "ganool", "rarbgx"];
const TRUSTED_GROUPS: &[&str] = &[
    "framestor",
    "don",
    "ctrlhd",
    "ebp",
    "ntb",
    "tigole",
    "qxr",
    "flux",
    "cmrg",
    "sigma",
    "tepes",
    "hone",
    "byndr",
    "playweb",
    "nima4k",
    "mama",
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum PackFit {
    NotApplicable,
    Wanted,
    Oversized,
}

pub(super) struct Context<'a> {
    pub policy: &'a ReleasePolicy,
    pub original_language: Option<&'a str>,
    pub runtime_minutes: Option<u32>,
    pub title_year: Option<u64>,
    pub pack_fit: PackFit,
}

const LAST_YEAR_WITHOUT_HD_RELEASES: u64 = 2005;
const PREFERRED_POINTS: i32 = 120;
const AVOIDED_POINTS: i32 = -150;
const PREFERRED_LANGUAGE_POINTS: i32 = 60;
const PACK_PREFERRED_POINTS: i32 = 150;

pub(super) struct Verdict {
    pub rejections: Vec<&'static str>,
    pub lines: Vec<ScoreLine>,
}

impl Verdict {
    pub fn score(&self) -> i32 {
        self.lines.iter().map(|line| line.points).sum()
    }

    fn add(&mut self, code: &'static str, points: i32) {
        if points != 0 {
            self.lines.push(ScoreLine {
                code: code.into(),
                points,
                label: None,
            });
        }
    }
}

fn resolution_points(
    resolution: Option<u16>,
    policy: &ReleasePolicy,
    title_year: Option<u64>,
    verdict: &mut Verdict,
) {
    let target = policy.target_resolution;
    let Some(resolution) = resolution else {
        verdict.add("resolution_unknown", -120);
        return;
    };
    if !policy.accepted_resolutions.is_empty() {
        if !policy.accepted_resolutions.contains(&resolution) {
            verdict.rejections.push("resolution_not_accepted");
        } else if target == Some(resolution) {
            verdict.add("resolution_on_target", 300);
        } else {
            verdict.add("resolution_accepted", 120);
        }
        return;
    }
    let Some(target) = target else {
        verdict.add(
            "resolution",
            match resolution {
                2160 => 300,
                1080 => 260,
                720 => 150,
                _ => 40,
            },
        );
        return;
    };
    if resolution > target {
        verdict.rejections.push("above_target_resolution");
    } else if resolution == target {
        verdict.add("resolution_on_target", 300);
    } else if target == 2160 {
        verdict.rejections.push("below_target_resolution");
    } else if resolution < 720 {
        if title_year.is_some_and(|year| year <= LAST_YEAR_WITHOUT_HD_RELEASES) {
            verdict.add("resolution_below_target", 20);
        } else {
            verdict.rejections.push("below_target_resolution");
        }
    } else {
        verdict.add("resolution_below_target", 120);
    }
}

fn source_points(source: ReleaseSource, tier: QualityTier) -> i32 {
    match (source, tier) {
        (ReleaseSource::Remux, QualityTier::Best) => 220,
        (ReleaseSource::Remux, QualityTier::Balanced) => 90,
        (ReleaseSource::Remux, QualityTier::Compact) => -60,
        (ReleaseSource::Bluray, QualityTier::Best) => 180,
        (ReleaseSource::Bluray, _) => 190,
        (ReleaseSource::WebDl, QualityTier::Best) => 150,
        (ReleaseSource::WebDl, _) => 170,
        (ReleaseSource::WebRip, _) => 110,
        (ReleaseSource::Hdtv, _) => 50,
        (ReleaseSource::Dvd, _) => 10,
        (ReleaseSource::Unknown, _) => 30,
        (ReleaseSource::PreRelease, _) => 0,
    }
}

fn codec_points(codec: ReleaseCodec, resolution: Option<u16>, tier: QualityTier) -> i32 {
    let efficient = tier != QualityTier::Best;
    match codec {
        ReleaseCodec::Av1 => {
            if efficient {
                80
            } else {
                40
            }
        }
        ReleaseCodec::Hevc => {
            if efficient {
                70
            } else {
                40
            }
        }
        ReleaseCodec::Avc => {
            if resolution == Some(2160) {
                -60
            } else if efficient {
                20
            } else {
                30
            }
        }
        ReleaseCodec::Vc1 | ReleaseCodec::Mpeg2 => -20,
        ReleaseCodec::Unknown => 0,
    }
}

fn hdr_points(hdr: ReleaseHdr, resolution: Option<u16>) -> i32 {
    if resolution != Some(2160) {
        return match hdr {
            ReleaseHdr::DolbyVisionHdr10Plus
            | ReleaseHdr::DolbyVisionHdr
            | ReleaseHdr::Hdr10Plus
            | ReleaseHdr::Hdr10 => 15,
            ReleaseHdr::DolbyVision | ReleaseHdr::Hlg => 5,
            ReleaseHdr::Sdr => 0,
        };
    }
    match hdr {
        ReleaseHdr::DolbyVisionHdr10Plus => 90,
        ReleaseHdr::DolbyVisionHdr => 80,
        ReleaseHdr::Hdr10Plus => 65,
        ReleaseHdr::Hdr10 => 55,
        ReleaseHdr::DolbyVision => 15,
        ReleaseHdr::Hlg => 25,
        ReleaseHdr::Sdr => -50,
    }
}

fn audio_points(traits: &ReleaseTraits, tier: QualityTier) -> i32 {
    let base = match traits.audio {
        ReleaseAudio::TrueHdAtmos => 100,
        ReleaseAudio::DtsX => 92,
        ReleaseAudio::TrueHd => 85,
        ReleaseAudio::DtsHdMa => 80,
        ReleaseAudio::EAc3Atmos => 75,
        ReleaseAudio::Flac => 70,
        ReleaseAudio::Lpcm => 65,
        ReleaseAudio::DtsHd => 58,
        ReleaseAudio::EAc3 => 55,
        ReleaseAudio::Dts => 45,
        ReleaseAudio::Ac3 => 40,
        ReleaseAudio::Opus => 35,
        ReleaseAudio::Aac => 28,
        ReleaseAudio::Mp3 => 5,
        ReleaseAudio::Unknown => 15,
    };
    let channels = match traits.channels.as_deref() {
        Some("7.1") => 15,
        Some("5.1") => 10,
        Some("2.0") => -10,
        Some("1.0") => -30,
        _ => 0,
    };
    let total = base + channels;
    if tier == QualityTier::Compact {
        total / 2
    } else {
        total
    }
}

fn expected_bitrate(traits: &ReleaseTraits) -> Option<(f64, f64)> {
    let efficient = matches!(traits.codec, ReleaseCodec::Hevc | ReleaseCodec::Av1);
    let range = match (traits.resolution?, traits.source, efficient) {
        (2160, ReleaseSource::Remux, _) => (35.0, 110.0),
        (1080, ReleaseSource::Remux, _) => (15.0, 50.0),
        (2160, _, true) => (8.0, 45.0),
        (2160, _, false) => (15.0, 60.0),
        (1080, _, true) => (2.0, 14.0),
        (1080, _, false) => (4.0, 20.0),
        (720, _, true) => (1.0, 6.0),
        (720, _, false) => (2.0, 9.0),
        _ => return None,
    };
    Some(range)
}

fn size_points(
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    policy: &ReleasePolicy,
    runtime: Option<u32>,
    verdict: &mut Verdict,
) {
    let Some(minutes) = runtime.filter(|minutes| *minutes > 0) else {
        return;
    };
    let gigabytes_per_hour = release.size as f64 / 1_000_000_000.0 / (f64::from(minutes) / 60.0);
    if policy
        .min_gb_per_hour
        .is_some_and(|minimum| gigabytes_per_hour < minimum)
    {
        verdict.rejections.push("size_per_hour_too_low");
    }
    if policy
        .max_gb_per_hour
        .is_some_and(|maximum| gigabytes_per_hour > maximum)
    {
        verdict.rejections.push("size_per_hour_too_high");
    }
    let tier = policy.tier;
    let Some((low, high)) = expected_bitrate(traits) else {
        return;
    };
    let mbps = (release.size as f64 * 8.0) / (f64::from(minutes) * 60.0) / 1_000_000.0;
    if mbps < low * 0.4 && !traits.is_pack() {
        verdict.rejections.push("bitrate_too_low");
    } else if mbps < low {
        verdict.add("bitrate_starved", -70);
    } else if mbps > high * 1.5 {
        verdict.add(
            "bitrate_excessive",
            match tier {
                QualityTier::Best => -20,
                QualityTier::Balanced => -120,
                QualityTier::Compact => -220,
            },
        );
    } else if mbps > high {
        verdict.add(
            "bitrate_high",
            match tier {
                QualityTier::Best => 0,
                QualityTier::Balanced => -40,
                QualityTier::Compact => -120,
            },
        );
    } else {
        verdict.add("bitrate_healthy", 40);
        if tier == QualityTier::Compact {
            let position = (mbps - low) / (high - low);
            verdict.add("bitrate_compact", (40.0 * (1.0 - position)) as i32);
        }
    }
}

fn language_points(languages: &[String], context: &Context<'_>, verdict: &mut Verdict) {
    if languages.is_empty() {
        verdict.add("language_unknown", -10);
        return;
    }
    let requested = context
        .policy
        .language
        .as_deref()
        .map(super::release_name::language_codes)
        .unwrap_or_default();
    if !requested.is_empty() {
        let matched = requested
            .iter()
            .filter(|code| languages.contains(code))
            .count();
        if matched > 0 {
            verdict.add("language_requested", 40 * matched as i32);
        }
    }
    let preferred = context
        .policy
        .preferred_languages
        .iter()
        .flat_map(|language| super::release_name::language_codes(language))
        .filter(|code| languages.contains(code))
        .count();
    verdict.add(
        "language_preferred",
        PREFERRED_LANGUAGE_POINTS * preferred as i32,
    );
    if let Some(original) = context.original_language {
        if languages.iter().any(|language| language == original) {
            verdict.add(
                "language_original",
                if requested.is_empty() { 60 } else { 120 },
            );
        } else if requested.is_empty() {
            match context.policy.preferences.extras.get("dub_only") {
                Some(Preference::Block) => verdict.rejections.push("dub_only_blocked"),
                Some(Preference::Neutral) => {}
                _ => verdict.add("language_dub_only", -250),
            }
        }
    }
}

fn enum_name<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_default()
}

struct CategoryCodes {
    blocked: &'static str,
    missing: &'static str,
    preferred: &'static str,
    avoided: &'static str,
}

fn category_points(
    preferences: &BTreeMap<String, Preference>,
    value: &str,
    codes: &CategoryCodes,
    verdict: &mut Verdict,
) {
    let chosen = preferences.get(value).copied().unwrap_or_default();
    if preferences
        .values()
        .any(|item| *item == Preference::Require)
        && chosen != Preference::Require
    {
        verdict.rejections.push(codes.missing);
    }
    match chosen {
        Preference::Block => verdict.rejections.push(codes.blocked),
        Preference::Avoid => verdict.add(codes.avoided, AVOIDED_POINTS),
        Preference::Prefer => verdict.add(codes.preferred, PREFERRED_POINTS),
        Preference::Neutral | Preference::Require => {}
    }
}

struct ExtraTrait {
    key: &'static str,
    present: bool,
    default: Preference,
    rejection: &'static str,
    line: &'static str,
    avoid_points: i32,
}

fn extra_points(
    preferences: &BTreeMap<String, Preference>,
    item: ExtraTrait,
    verdict: &mut Verdict,
) {
    match (
        item.present,
        preferences.get(item.key).copied().unwrap_or(item.default),
    ) {
        (true, Preference::Block) => verdict.rejections.push(item.rejection),
        (true, Preference::Avoid) => verdict.add(item.line, item.avoid_points),
        (true, Preference::Prefer) => verdict.add(item.line, PREFERRED_POINTS),
        (false, Preference::Require) => verdict.rejections.push("required_trait_missing"),
        _ => {}
    }
}

fn pack_points(traits: &ReleaseTraits, context: &Context<'_>, verdict: &mut Verdict) {
    if context.pack_fit == PackFit::NotApplicable {
        return;
    }
    let preference = context.policy.packs;
    if traits.is_pack() {
        if preference == PackPreference::EpisodesOnly {
            verdict.rejections.push("pack_not_allowed");
        }
        if context.pack_fit == PackFit::Wanted {
            verdict.add("season_pack", 90);
            if preference == PackPreference::Prefer {
                verdict.add("pack_preferred", PACK_PREFERRED_POINTS);
            }
        } else {
            verdict.add("season_pack_oversized", -100);
        }
    } else if preference == PackPreference::PacksOnly && context.pack_fit == PackFit::Wanted {
        verdict.rejections.push("episode_not_allowed");
    }
}

fn group_points(group: Option<&str>, verdict: &mut Verdict) {
    let Some(group) = group else {
        return;
    };
    let lower = group.to_ascii_lowercase();
    if TRUSTED_GROUPS.contains(&lower.as_str()) {
        verdict.add("trusted_group", 25);
    } else if LOW_QUALITY_GROUPS.contains(&lower.as_str()) {
        verdict.add("low_quality_group", -120);
    }
}

pub(super) fn apply(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    context: &Context<'_>,
) {
    let mut traits = assessment.traits.clone();
    for code in release
        .language
        .as_deref()
        .map(super::release_name::language_codes)
        .unwrap_or_default()
    {
        if !traits.languages.contains(&code) {
            traits.languages.push(code);
        }
    }
    if traits.includes_original
        && let Some(original) = context.original_language
        && !traits.languages.iter().any(|code| code == original)
    {
        traits.languages.push(original.to_owned());
    }
    let verdict = assess(release, &traits, context);
    assessment.score += verdict.score();
    for rejection in &verdict.rejections {
        assessment.eligible = false;
        assessment.reasons.push((*rejection).to_owned());
    }
    assessment.breakdown = verdict.lines;
    assessment.traits = traits;
}

fn assess(release: &IndexedRelease, traits: &ReleaseTraits, context: &Context<'_>) -> Verdict {
    let policy = context.policy;
    let mut verdict = Verdict {
        rejections: Vec::new(),
        lines: Vec::new(),
    };
    let preferences = &policy.preferences;
    if traits.source == ReleaseSource::PreRelease && !preferences.source.contains_key("pre_release")
    {
        verdict.rejections.push("pre_release_source");
    }
    for item in [
        ExtraTrait {
            key: "disc_image",
            present: traits.disc_image,
            default: Preference::Block,
            rejection: "disc_image",
            line: "disc_image",
            avoid_points: AVOIDED_POINTS,
        },
        ExtraTrait {
            key: "three_d",
            present: traits.three_d,
            default: Preference::Block,
            rejection: "three_dimensional",
            line: "three_dimensional",
            avoid_points: AVOIDED_POINTS,
        },
        ExtraTrait {
            key: "hardcoded",
            present: traits.hardcoded,
            default: Preference::Block,
            rejection: "hardcoded_subtitles",
            line: "hardcoded_subtitles",
            avoid_points: AVOIDED_POINTS,
        },
        ExtraTrait {
            key: "poor_audio",
            present: traits.poor_audio,
            default: Preference::Avoid,
            rejection: "poor_audio_blocked",
            line: "poor_audio_source",
            avoid_points: -180,
        },
        ExtraTrait {
            key: "upscaled",
            present: traits.upscaled,
            default: Preference::Avoid,
            rejection: "upscaled_blocked",
            line: "upscaled",
            avoid_points: -150,
        },
        ExtraTrait {
            key: "subtitled",
            present: traits.subtitled,
            default: Preference::Avoid,
            rejection: "subtitled_blocked",
            line: "subtitled_release",
            avoid_points: -30,
        },
        ExtraTrait {
            key: "dual_audio",
            present: traits.includes_original,
            default: Preference::Neutral,
            rejection: "dual_audio_blocked",
            line: "dual_audio",
            avoid_points: AVOIDED_POINTS,
        },
    ] {
        extra_points(&preferences.extras, item, &mut verdict);
    }
    category_points(
        &preferences.source,
        &enum_name(&traits.source),
        &CategoryCodes {
            blocked: "blocked_source",
            missing: "required_source_missing",
            preferred: "preferred_source",
            avoided: "avoided_source",
        },
        &mut verdict,
    );
    category_points(
        &preferences.codec,
        &enum_name(&traits.codec),
        &CategoryCodes {
            blocked: "blocked_codec",
            missing: "required_codec_missing",
            preferred: "preferred_codec",
            avoided: "avoided_codec",
        },
        &mut verdict,
    );
    category_points(
        &preferences.hdr,
        &enum_name(&traits.hdr),
        &CategoryCodes {
            blocked: "blocked_hdr",
            missing: "required_hdr_missing",
            preferred: "preferred_hdr",
            avoided: "avoided_hdr",
        },
        &mut verdict,
    );
    category_points(
        &preferences.audio,
        &enum_name(&traits.audio),
        &CategoryCodes {
            blocked: "blocked_audio",
            missing: "required_audio_missing",
            preferred: "preferred_audio",
            avoided: "avoided_audio",
        },
        &mut verdict,
    );
    resolution_points(traits.resolution, policy, context.title_year, &mut verdict);
    verdict.add("source", source_points(traits.source, policy.tier));
    verdict.add(
        "codec",
        codec_points(traits.codec, traits.resolution, policy.tier),
    );
    verdict.add("hdr", hdr_points(traits.hdr, traits.resolution));
    verdict.add("audio", audio_points(traits, policy.tier));
    size_points(
        release,
        traits,
        policy,
        context.runtime_minutes,
        &mut verdict,
    );
    language_points(&traits.languages, context, &mut verdict);
    group_points(
        release.release_group.as_deref().or(traits.group.as_deref()),
        &mut verdict,
    );
    if traits.proper {
        verdict.add("proper_or_repack", 15);
    }
    pack_points(traits, context, &mut verdict);
    verdict
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::{models::IndexedRelease, release_name::parse};

    fn gigabytes(value: f64) -> u64 {
        (value * 1_000_000_000.0) as u64
    }

    fn release(title: &str, size: f64, languages: &str) -> IndexedRelease {
        IndexedRelease {
            title: title.into(),
            size: gigabytes(size),
            published_at: None,
            categories: vec![2040],
            passworded: false,
            inner_archive: false,
            language: Some(languages.into()),
            release_group: None,
            imdb_id: None,
            tmdb_id: None,
            season: None,
            episode: None,
            subtitles: None,
        }
    }

    fn rate(item: &IndexedRelease, policy: &ReleasePolicy, runtime: u32) -> Verdict {
        let mut traits = parse(&item.title);
        traits.languages =
            super::super::release_name::language_codes(item.language.as_deref().unwrap());
        assess(
            item,
            &traits,
            &Context {
                policy,
                original_language: Some("en"),
                runtime_minutes: Some(runtime),
                title_year: None,
                pack_fit: PackFit::NotApplicable,
            },
        )
    }

    #[test]
    fn balanced_prefers_efficient_encode_over_bloated_remux_at_1080p() {
        let policy = ReleasePolicy {
            tier: QualityTier::Balanced,
            target_resolution: Some(1080),
            ..Default::default()
        };
        let encode = rate(
            &release(
                "Evil.Dead.Burn.2026.1080p.BluRay.DDP5.1.Atmos.x265-GRP",
                7.0,
                "English",
            ),
            &policy,
            98,
        );
        let remux = rate(
            &release(
                "Evil.Dead.Burn.2026.BluRay.1080p.TrueHD.Atmos.7.1.AVC.REMUX-FraMeSToR",
                36.3,
                "English",
            ),
            &policy,
            98,
        );
        assert!(encode.rejections.is_empty());
        assert!(
            encode.score() > remux.score(),
            "{} vs {}",
            encode.score(),
            remux.score()
        );
    }

    #[test]
    fn best_prefers_remux_with_lossless_audio_on_the_4k_target() {
        let policy = ReleasePolicy {
            tier: QualityTier::Best,
            target_resolution: Some(2160),
            ..Default::default()
        };
        let remux = rate(
            &release(
                "Evil.Dead.Burn.2026.2160p.UHD.BluRay.DV.HDR.TrueHD.Atmos.7.1.HEVC.Remux-NIMA4K",
                80.0,
                "English",
            ),
            &policy,
            98,
        );
        let web = rate(
            &release(
                "Evil.Dead.Burn.2026.2160p.WEB-DL.DDP5.1.Atmos.DV.H.265-JustKidding",
                23.8,
                "English",
            ),
            &policy,
            98,
        );
        assert!(remux.rejections.is_empty());
        assert!(remux.score() > web.score());
    }

    #[test]
    fn rejects_out_of_target_resolutions_and_impossible_bitrates() {
        let policy = ReleasePolicy {
            target_resolution: Some(1080),
            ..Default::default()
        };
        assert!(
            rate(
                &release("Movie.2026.2160p.WEB-DL.x265-GRP", 12.0, "English"),
                &policy,
                100
            )
            .rejections
            .contains(&"above_target_resolution")
        );
        assert!(
            rate(
                &release("Movie.2026.1080p.BluRay.x264-GRP", 0.2, "English"),
                &policy,
                100
            )
            .rejections
            .contains(&"bitrate_too_low")
        );
        let uhd = ReleasePolicy {
            target_resolution: Some(2160),
            ..Default::default()
        };
        assert!(
            rate(
                &release("Movie.2026.1080p.BluRay.x265-GRP", 6.0, "English"),
                &uhd,
                100
            )
            .rejections
            .contains(&"below_target_resolution")
        );
    }

    #[test]
    fn dub_only_release_loses_to_the_original_language_cut() {
        let policy = ReleasePolicy {
            target_resolution: Some(1080),
            ..Default::default()
        };
        let dub = rate(
            &release(
                "Evil.Dead.Burn.2026.UNCUT.German.DTSHD.1080p.BluRay.x265-FD",
                4.6,
                "German",
            ),
            &policy,
            98,
        );
        let original = rate(
            &release(
                "Evil.Dead.Burn.2026.1080p.BluRay.HEVC.x265.5.1-BONE",
                2.5,
                "English",
            ),
            &policy,
            98,
        );
        assert!(original.score() > dub.score());
    }

    #[test]
    fn standard_definition_is_only_acceptable_for_titles_older_than_hd_releases() {
        let policy = ReleasePolicy {
            target_resolution: Some(1080),
            ..Default::default()
        };
        let item = release(
            "Old.Show.S01E01.480p.WEB-DL.AAC2.0.H.264-GRP",
            0.4,
            "English",
        );
        let judge = |title_year| {
            let traits = parse(&item.title);
            assess(
                &item,
                &traits,
                &Context {
                    policy: &policy,
                    original_language: Some("en"),
                    runtime_minutes: None,
                    title_year,
                    pack_fit: PackFit::NotApplicable,
                },
            )
        };
        assert!(judge(Some(1962)).rejections.is_empty());
        assert!(
            judge(Some(2020))
                .rejections
                .contains(&"below_target_resolution")
        );
        assert!(judge(None).rejections.contains(&"below_target_resolution"));
    }

    #[test]
    fn dual_audio_beats_a_better_encoded_german_only_release() {
        let policy = ReleasePolicy {
            target_resolution: Some(1080),
            language: Some("de".into()),
            ..Default::default()
        };
        let judge = |title: &str, size: f64| {
            let mut item = release(title, size, "");
            item.language = None;
            let mut assessment = ReleaseAssessment {
                eligible: true,
                review_required: false,
                score: 0,
                reasons: vec![],
                format: Default::default(),
                traits: parse(title),
                breakdown: vec![],
                coverage: None,
            };
            apply(
                &mut assessment,
                &item,
                &Context {
                    policy: &policy,
                    original_language: Some("en"),
                    runtime_minutes: Some(96),
                    title_year: Some(1968),
                    pack_fit: PackFit::NotApplicable,
                },
            );
            assessment
        };
        let dual = judge(
            "Die.Nacht.der.lebenden.Toten.1968.German.DL.1080p.WEB.H264-GRP",
            8.0,
        );
        let german = judge(
            "Die.Nacht.der.lebenden.Toten.1968.German.1080p.BluRay.x265-GRP",
            4.0,
        );
        assert_eq!(dual.traits.languages, vec!["de", "en"]);
        assert!(
            dual.score > german.score,
            "{} vs {}",
            dual.score,
            german.score
        );
    }

    #[test]
    fn german_request_ranks_real_indexer_results_like_the_library() {
        let policy = ReleasePolicy {
            target_resolution: Some(1080),
            language: Some("de".into()),
            ..Default::default()
        };
        let results = [
            (
                "Night.of.the.Living.Dead.1968.1080p.MAX.WEB-DL.DDP2.0.H.264-GPRS",
                7.7,
                "English",
            ),
            (
                "Night.of.the.Living.Dead.1968.1080p.35mm.Scan.Blu-ray.Remux.AVC.DD.2.0-SeeNoEvil",
                20.4,
                "English",
            ),
            (
                "Night.Of.The.Living.Dead.1968.German.AC3.BDRIP.x264-AG",
                2.0,
                "German",
            ),
            (
                "Die Nacht der lebenden Toten 1968 REMASTERED German DL FS 1080p BluRay x264-CONTRiBUTiON",
                8.8,
                "English,German",
            ),
            (
                "Die.Nacht.der.lebenden.Toten.1968.German.Dubbed.PCM.ML.1080p.BluRay.AVC-Gans",
                39.3,
                "",
            ),
            (
                "Night.of.the.Living.Dead.1968.German.DL.1080p.BDRip.h265-WOTT",
                4.9,
                "",
            ),
            (
                "Die.Nacht.der.lebenden.Toten.1968.German.DL.2160p.UHD.BluRay.SDR.HEVC.Remux-NIMA4K",
                49.8,
                "",
            ),
        ];
        let ranked = results
            .iter()
            .filter_map(|(title, size, languages)| {
                let mut item = release(title, *size, languages);
                item.language = (!languages.is_empty()).then(|| (*languages).to_owned());
                let mut assessment =
                    super::super::policy::assess(&item, &policy, &[2040], Some("en"));
                apply(
                    &mut assessment,
                    &item,
                    &Context {
                        policy: &policy,
                        original_language: Some("en"),
                        runtime_minutes: Some(96),
                        title_year: Some(1968),
                        pack_fit: PackFit::NotApplicable,
                    },
                );
                assessment.eligible.then_some((*title, assessment.score))
            })
            .max_by_key(|(_, score)| *score);
        assert_eq!(
            ranked.map(|(title, _)| title),
            Some("Night.of.the.Living.Dead.1968.German.DL.1080p.BDRip.h265-WOTT")
        );
    }

    #[test]
    fn preferences_can_block_require_favour_and_relax_defaults() {
        let title = "Movie.2026.1080p.WEB-DL.DDP5.1.H.265-GRP";
        let judge = |edit: &dyn Fn(&mut ReleasePolicy)| {
            let mut policy = ReleasePolicy {
                target_resolution: Some(1080),
                ..Default::default()
            };
            edit(&mut policy);
            rate(&release(title, 4.0, "English"), &policy, 100)
        };
        let baseline = judge(&|_| {}).score();
        let codec = |value: Preference| {
            move |policy: &mut ReleasePolicy| {
                policy.preferences.codec.insert("hevc".into(), value);
            }
        };
        assert_eq!(
            judge(&codec(Preference::Prefer)).score(),
            baseline + PREFERRED_POINTS
        );
        assert_eq!(
            judge(&codec(Preference::Avoid)).score(),
            baseline + AVOIDED_POINTS
        );
        assert!(judge(&codec(Preference::Require)).rejections.is_empty());
        assert!(
            judge(&codec(Preference::Block))
                .rejections
                .contains(&"blocked_codec")
        );
        assert!(
            judge(&|policy| {
                policy
                    .preferences
                    .source
                    .insert("remux".into(), Preference::Require);
            })
            .rejections
            .contains(&"required_source_missing")
        );
        assert!(
            judge(&|policy| {
                policy
                    .preferences
                    .extras
                    .insert("dual_audio".into(), Preference::Require);
            })
            .rejections
            .contains(&"required_trait_missing")
        );
        let hardcoded = release("Movie.2026.1080p.WEB-DL.HC.x264-GRP", 4.0, "English");
        let mut relaxed = ReleasePolicy::default();
        assert!(!rate(&hardcoded, &relaxed, 100).rejections.is_empty());
        relaxed
            .preferences
            .extras
            .insert("hardcoded".into(), Preference::Neutral);
        assert!(rate(&hardcoded, &relaxed, 100).rejections.is_empty());
    }

    #[test]
    fn accepted_resolutions_and_size_per_hour_are_hard_limits() {
        let item = release("Movie.2026.720p.WEB-DL.x264-GRP", 2.0, "English");
        let only_4k = ReleasePolicy {
            accepted_resolutions: vec![2160, 1080],
            target_resolution: Some(2160),
            ..Default::default()
        };
        assert!(
            rate(&item, &only_4k, 100)
                .rejections
                .contains(&"resolution_not_accepted")
        );
        let with_720 = ReleasePolicy {
            accepted_resolutions: vec![1080, 720],
            target_resolution: Some(1080),
            ..Default::default()
        };
        assert!(rate(&item, &with_720, 100).rejections.is_empty());
        let capped = ReleasePolicy {
            max_gb_per_hour: Some(1.0),
            ..Default::default()
        };
        assert!(
            rate(&item, &capped, 60)
                .rejections
                .contains(&"size_per_hour_too_high")
        );
        let floor = ReleasePolicy {
            min_gb_per_hour: Some(3.0),
            ..Default::default()
        };
        assert!(
            rate(&item, &floor, 60)
                .rejections
                .contains(&"size_per_hour_too_low")
        );
    }

    #[test]
    fn rejects_cam_and_disc_images() {
        let policy = ReleasePolicy::default();
        assert!(
            rate(
                &release("Clayface.2026.German.CAM.1080p.x264-LiNEUP", 4.6, "German"),
                &policy,
                100
            )
            .rejections
            .contains(&"pre_release_source")
        );
        assert!(
            rate(
                &release(
                    "Evil.Dead.Burn.2026.MULTi.COMPLETE.BLURAY-AKENATON",
                    41.3,
                    "English"
                ),
                &policy,
                98
            )
            .rejections
            .contains(&"disc_image")
        );
    }

    #[test]
    fn compact_prefers_the_smaller_healthy_encode() {
        let policy = ReleasePolicy {
            tier: QualityTier::Compact,
            target_resolution: Some(1080),
            ..Default::default()
        };
        let small = rate(
            &release("Movie.2026.1080p.WEB-DL.DDP5.1.x265-GRP", 2.4, "English"),
            &policy,
            100,
        );
        let large = rate(
            &release("Movie.2026.1080p.WEB-DL.DDP5.1.x265-GRP", 9.0, "English"),
            &policy,
            100,
        );
        assert!(small.score() > large.score());
    }
}
