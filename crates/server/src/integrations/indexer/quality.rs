use super::{
    models::{IndexedRelease, ReleaseAssessment, ReleasePolicy, ScoreLine, UpgradeBaseline},
    release_name::{ReleaseAudio, ReleaseCodec, ReleaseHdr, ReleaseSource, ReleaseTraits},
};
use crate::wanted::models::{ReleaseFeature, resolution_class};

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
const UNTAGGED_LANGUAGE: &str = "en";
const UPGRADE_MARGIN: i32 = 100;
const PREFERRED_LANGUAGE_POINTS: i32 = 60;
const STRONGEST_FEATURE_POINTS: i32 = 200;
const WEAKEST_FEATURE_POINTS: i32 = 10;
const FEATURE_POINTS_DECAY: f64 = 0.75;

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

struct Weights {
    ranked: Vec<(ReleaseFeature, i32)>,
}

impl Weights {
    fn new(policy: &ReleasePolicy) -> Self {
        Self {
            ranked: policy
                .preferences
                .wanted()
                .enumerate()
                .map(|(position, feature)| {
                    let points = f64::from(STRONGEST_FEATURE_POINTS)
                        * FEATURE_POINTS_DECAY.powi(position as i32);
                    (feature, (points.round() as i32).max(WEAKEST_FEATURE_POINTS))
                })
                .collect(),
        }
    }

    fn of(&self, feature: ReleaseFeature) -> Option<i32> {
        self.ranked
            .iter()
            .find(|(wanted, _)| *wanted == feature)
            .map(|(_, points)| *points)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum BitrateTaste {
    Lean,
    Balanced,
    Generous,
}

impl BitrateTaste {
    fn of(weights: &Weights) -> Self {
        let remux = weights.of(ReleaseFeature::Remux);
        let smaller = weights.of(ReleaseFeature::SmallerFiles);
        match (remux, smaller) {
            (Some(remux), Some(smaller)) if remux > smaller => Self::Generous,
            (Some(_), None) => Self::Generous,
            (_, Some(_)) => Self::Lean,
            (None, None) => Self::Balanced,
        }
    }
}

fn resolution_points(
    resolution: Option<u16>,
    policy: &ReleasePolicy,
    title_year: Option<u64>,
    verdict: &mut Verdict,
) {
    let Some(wanted) = policy.resolution else {
        let Some(found) = resolution else {
            verdict.add("resolution_unknown", -120);
            return;
        };
        verdict.add(
            "resolution",
            match resolution_class(found) {
                2160 => 300,
                1080 => 260,
                720 => 150,
                _ => 40,
            },
        );
        return;
    };
    let lowest = policy.fallback_resolution.unwrap_or(wanted);
    let Some(found) = resolution else {
        if lowest == wanted {
            verdict.rejections.push("resolution_unknown");
        } else {
            verdict.add("resolution_unknown", -120);
        }
        return;
    };
    let class = resolution_class(found);
    if class > wanted {
        verdict.rejections.push("above_wanted_resolution");
    } else if class == wanted {
        verdict.add("resolution_wanted", 300);
    } else if class >= lowest {
        verdict.add("resolution_fallback", 120);
    } else if lowest < wanted
        && class < 720
        && title_year.is_some_and(|year| year <= LAST_YEAR_WITHOUT_HD_RELEASES)
    {
        verdict.add("resolution_older_title", 20);
    } else {
        verdict.rejections.push("below_fallback_resolution");
    }
}

fn source_points(source: ReleaseSource) -> i32 {
    match source {
        ReleaseSource::Bluray => 190,
        ReleaseSource::WebDl => 170,
        ReleaseSource::WebRip => 110,
        ReleaseSource::Remux => 90,
        ReleaseSource::Hdtv => 50,
        ReleaseSource::Unknown => 30,
        ReleaseSource::Dvd => 10,
        ReleaseSource::PreRelease => 0,
    }
}

fn codec_points(codec: ReleaseCodec, resolution: Option<u16>) -> i32 {
    match codec {
        ReleaseCodec::Avc if resolution == Some(2160) => -60,
        ReleaseCodec::Vc1 | ReleaseCodec::Mpeg2 => -20,
        _ => 0,
    }
}

fn audio_points(traits: &ReleaseTraits) -> i32 {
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
    (base + channels) / 2
}

fn has_hdr(hdr: ReleaseHdr) -> bool {
    matches!(
        hdr,
        ReleaseHdr::Hdr10
            | ReleaseHdr::Hdr10Plus
            | ReleaseHdr::DolbyVisionHdr
            | ReleaseHdr::DolbyVisionHdr10Plus
            | ReleaseHdr::Hlg
    )
}

fn has_dolby_vision(hdr: ReleaseHdr) -> bool {
    matches!(
        hdr,
        ReleaseHdr::DolbyVision | ReleaseHdr::DolbyVisionHdr | ReleaseHdr::DolbyVisionHdr10Plus
    )
}

fn has_lossless_audio(audio: ReleaseAudio) -> bool {
    matches!(
        audio,
        ReleaseAudio::TrueHdAtmos
            | ReleaseAudio::TrueHd
            | ReleaseAudio::DtsX
            | ReleaseAudio::DtsHdMa
            | ReleaseAudio::Flac
            | ReleaseAudio::Lpcm
    )
}

fn has_immersive_audio(audio: ReleaseAudio) -> bool {
    matches!(
        audio,
        ReleaseAudio::TrueHdAtmos | ReleaseAudio::DtsX | ReleaseAudio::EAc3Atmos
    )
}

fn has_surround(traits: &ReleaseTraits) -> bool {
    match traits.channels.as_deref() {
        Some("5.1" | "7.1") => true,
        Some(_) => false,
        None => has_lossless_audio(traits.audio) || has_immersive_audio(traits.audio),
    }
}

fn trusted_group(group: Option<&str>) -> bool {
    group.is_some_and(|group| TRUSTED_GROUPS.contains(&group.to_ascii_lowercase().as_str()))
}

fn feature_code(feature: ReleaseFeature) -> &'static str {
    match feature {
        ReleaseFeature::OriginalAudio => "feature_original_audio",
        ReleaseFeature::Hdr => "feature_hdr",
        ReleaseFeature::SurroundSound => "feature_surround_sound",
        ReleaseFeature::Bluray => "feature_bluray",
        ReleaseFeature::Hevc => "feature_hevc",
        ReleaseFeature::TrustedGroups => "feature_trusted_groups",
        ReleaseFeature::Uncensored => "feature_uncensored",
        ReleaseFeature::DualAudio => "feature_dual_audio",
        ReleaseFeature::DolbyVision => "feature_dolby_vision",
        ReleaseFeature::ImmersiveAudio => "feature_immersive_audio",
        ReleaseFeature::LosslessAudio => "feature_lossless_audio",
        ReleaseFeature::SeasonPacks => "feature_season_packs",
        ReleaseFeature::SmallerFiles => "feature_smaller_files",
        ReleaseFeature::Remux => "feature_remux",
        ReleaseFeature::Av1 => "feature_av1",
    }
}

fn feature_points(
    traits: &ReleaseTraits,
    group: Option<&str>,
    weights: &Weights,
    verdict: &mut Verdict,
) {
    for (feature, points) in &weights.ranked {
        let present = match feature {
            ReleaseFeature::Hdr => has_hdr(traits.hdr),
            ReleaseFeature::DolbyVision => has_dolby_vision(traits.hdr),
            ReleaseFeature::SurroundSound => has_surround(traits),
            ReleaseFeature::Bluray => {
                matches!(traits.source, ReleaseSource::Bluray | ReleaseSource::Remux)
            }
            ReleaseFeature::Hevc => traits.codec == ReleaseCodec::Hevc,
            ReleaseFeature::Av1 => traits.codec == ReleaseCodec::Av1,
            ReleaseFeature::TrustedGroups => trusted_group(group),
            ReleaseFeature::Uncensored => traits.uncensored,
            ReleaseFeature::DualAudio => traits.includes_original || traits.languages.len() > 1,
            ReleaseFeature::ImmersiveAudio => has_immersive_audio(traits.audio),
            ReleaseFeature::LosslessAudio => has_lossless_audio(traits.audio),
            ReleaseFeature::Remux => traits.source == ReleaseSource::Remux,
            ReleaseFeature::OriginalAudio
            | ReleaseFeature::SeasonPacks
            | ReleaseFeature::SmallerFiles => false,
        };
        if present {
            verdict.add(feature_code(*feature), *points);
        }
    }
    if traits.hdr == ReleaseHdr::DolbyVision && weights.of(ReleaseFeature::DolbyVision).is_none() {
        verdict.add("dolby_vision_without_hdr10", -100);
    }
}

fn expected_bitrate(traits: &ReleaseTraits) -> Option<(f64, f64)> {
    let efficient = matches!(traits.codec, ReleaseCodec::Hevc | ReleaseCodec::Av1);
    let range = match (
        traits.resolution.map(resolution_class)?,
        traits.source,
        efficient,
    ) {
        (2160, ReleaseSource::Remux, _) => (35.0, 110.0),
        (1080, ReleaseSource::Remux, _) => (15.0, 50.0),
        (2160, _, true) => (8.0, 60.0),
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
    runtime: Option<u32>,
    weights: &Weights,
    verdict: &mut Verdict,
) {
    let Some(minutes) = runtime.filter(|minutes| *minutes > 0) else {
        return;
    };
    let Some((low, high)) = expected_bitrate(traits) else {
        return;
    };
    let taste = BitrateTaste::of(weights);
    let mbps = (release.size as f64 * 8.0) / (f64::from(minutes) * 60.0) / 1_000_000.0;
    if mbps < low * 0.4 && !traits.is_pack() {
        verdict.rejections.push("bitrate_too_low");
    } else if mbps < low {
        verdict.add("bitrate_starved", -70);
    } else if mbps > high * 1.5 {
        verdict.add(
            "bitrate_excessive",
            match taste {
                BitrateTaste::Generous => -20,
                BitrateTaste::Balanced => -120,
                BitrateTaste::Lean => -220,
            },
        );
    } else if mbps > high {
        verdict.add(
            "bitrate_high",
            match taste {
                BitrateTaste::Generous => 0,
                BitrateTaste::Balanced => -40,
                BitrateTaste::Lean => -120,
            },
        );
    } else {
        verdict.add("bitrate_healthy", 40);
        if let Some(points) = weights.of(ReleaseFeature::SmallerFiles) {
            let position = (mbps - low) / (high - low);
            verdict.add(
                feature_code(ReleaseFeature::SmallerFiles),
                (f64::from(points) * (1.0 - position)) as i32,
            );
        }
    }
}

fn language_points(
    languages: &[String],
    context: &Context<'_>,
    weights: &Weights,
    verdict: &mut Verdict,
) {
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
    let matched = requested
        .iter()
        .filter(|code| languages.contains(code))
        .count();
    verdict.add("language_requested", 40 * matched as i32);
    let preferred = context
        .policy
        .preferences
        .preferred_languages
        .iter()
        .flat_map(|language| super::release_name::language_codes(language))
        .filter(|code| languages.contains(code))
        .count();
    verdict.add(
        "language_preferred",
        PREFERRED_LANGUAGE_POINTS * preferred as i32,
    );
    let (Some(original), Some(points)) = (
        context.original_language,
        weights.of(ReleaseFeature::OriginalAudio),
    ) else {
        return;
    };
    if languages.iter().any(|language| language == original) {
        verdict.add(feature_code(ReleaseFeature::OriginalAudio), points);
    } else if requested.is_empty() {
        verdict.add("language_dub_only", -points);
    }
}

fn pack_points(
    traits: &ReleaseTraits,
    context: &Context<'_>,
    weights: &Weights,
    verdict: &mut Verdict,
) {
    if context.pack_fit == PackFit::NotApplicable || !traits.is_pack() {
        return;
    }
    if context.pack_fit == PackFit::Wanted {
        verdict.add("season_pack", 90);
        if let Some(points) = weights.of(ReleaseFeature::SeasonPacks) {
            verdict.add(feature_code(ReleaseFeature::SeasonPacks), points);
        }
    } else {
        verdict.add("season_pack_oversized", -100);
    }
}

fn hygiene(traits: &ReleaseTraits, verdict: &mut Verdict) {
    for (present, rejection) in [
        (
            traits.source == ReleaseSource::PreRelease,
            "pre_release_source",
        ),
        (traits.disc_image, "disc_image"),
        (traits.three_d, "three_dimensional"),
        (traits.hardcoded, "hardcoded_subtitles"),
    ] {
        if present {
            verdict.rejections.push(rejection);
        }
    }
    if traits.poor_audio {
        verdict.add("poor_audio_source", -180);
    }
    if traits.upscaled {
        verdict.add("upscaled", -150);
    }
    if traits.proper {
        verdict.add("proper_or_repack", 15);
    }
}

fn merged(traits: &ReleaseTraits, language: Option<&str>, context: &Context<'_>) -> ReleaseTraits {
    let mut traits = traits.clone();
    for code in language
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
    if traits.languages.is_empty() && context.original_language == Some(UNTAGGED_LANGUAGE) {
        traits.languages.push(UNTAGGED_LANGUAGE.to_owned());
    }
    traits
}

fn is_upgrade(traits: &ReleaseTraits, score: i32, baseline: UpgradeBaseline) -> bool {
    let resolution = traits.resolution.map_or(0, resolution_class);
    resolution > baseline.resolution
        || (resolution == baseline.resolution && score >= baseline.score + UPGRADE_MARGIN)
}

fn upgrade_score(release: &IndexedRelease, traits: &ReleaseTraits, context: &Context<'_>) -> i32 {
    let single = Context {
        pack_fit: PackFit::NotApplicable,
        ..*context
    };
    assess(release, traits, &single).score()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum FileCondition {
    Poor,
    Fair,
    Good,
}

fn owned_file(size: u64) -> IndexedRelease {
    IndexedRelease {
        title: String::new(),
        size,
        published_at: None,
        categories: Vec::new(),
        passworded: false,
        inner_archive: false,
        language: None,
        release_group: None,
        imdb_id: None,
        tmdb_id: None,
        season: None,
        episode: None,
        subtitles: None,
    }
}

pub(super) fn baseline(
    traits: &ReleaseTraits,
    size: u64,
    context: &Context<'_>,
) -> UpgradeBaseline {
    let traits = merged(traits, None, context);
    UpgradeBaseline {
        resolution: traits.resolution.map_or(0, resolution_class),
        score: assess(&owned_file(size), &traits, context).score(),
    }
}

fn shown_by_files(feature: ReleaseFeature) -> bool {
    !matches!(
        feature,
        ReleaseFeature::OriginalAudio
            | ReleaseFeature::SeasonPacks
            | ReleaseFeature::SmallerFiles
            | ReleaseFeature::TrustedGroups
            | ReleaseFeature::Uncensored
    )
}

pub(super) fn condition(traits: &ReleaseTraits, size: u64, context: &Context<'_>) -> FileCondition {
    let traits = merged(traits, None, context);
    let verdict = assess(&owned_file(size), &traits, context);
    let has = |code: &str| verdict.lines.iter().any(|line| line.code == code);
    let below = match (
        traits.resolution.map(resolution_class),
        context.policy.resolution,
    ) {
        (Some(found), Some(wanted)) => found < wanted,
        (found, _) => found.is_none(),
    };
    if below
        || verdict
            .rejections
            .iter()
            .any(|rejection| *rejection != "above_wanted_resolution")
        || has("bitrate_starved")
        || source_points(traits.source) < source_points(ReleaseSource::WebRip)
    {
        return FileCondition::Poor;
    }
    let missing_top = Weights::new(context.policy)
        .ranked
        .iter()
        .map(|(feature, _)| *feature)
        .find(|feature| shown_by_files(*feature))
        .is_some_and(|feature| !has(feature_code(feature)));
    if missing_top
        || traits.source == ReleaseSource::WebRip
        || has("bitrate_excessive")
        || codec_points(traits.codec, traits.resolution) < 0
    {
        FileCondition::Fair
    } else {
        FileCondition::Good
    }
}

pub(super) fn apply(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    context: &Context<'_>,
) {
    let traits = merged(&assessment.traits, release.language.as_deref(), context);
    let verdict = assess(release, &traits, context);
    if let Some(baseline) = context.policy.upgrade
        && !is_upgrade(&traits, upgrade_score(release, &traits, context), baseline)
    {
        assessment.eligible = false;
        assessment.reasons.push("not_an_upgrade".to_owned());
    }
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
    let weights = Weights::new(policy);
    let group = release.release_group.as_deref().or(traits.group.as_deref());
    let mut verdict = Verdict {
        rejections: Vec::new(),
        lines: Vec::new(),
    };
    hygiene(traits, &mut verdict);
    resolution_points(traits.resolution, policy, context.title_year, &mut verdict);
    verdict.add("source", source_points(traits.source));
    verdict.add("codec", codec_points(traits.codec, traits.resolution));
    verdict.add("audio", audio_points(traits));
    feature_points(traits, group, &weights, &mut verdict);
    size_points(
        release,
        traits,
        context.runtime_minutes,
        &weights,
        &mut verdict,
    );
    language_points(&traits.languages, context, &weights, &mut verdict);
    if group.is_some_and(|group| LOW_QUALITY_GROUPS.contains(&group.to_ascii_lowercase().as_str()))
    {
        verdict.add("low_quality_group", -120);
    }
    pack_points(traits, context, &weights, &mut verdict);
    verdict
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        integrations::indexer::{models::IndexedRelease, release_name::parse},
        wanted::models::ReleasePreferences,
    };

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

    fn wanted(resolution: u16, fallback: u16) -> ReleasePolicy {
        ReleasePolicy {
            resolution: Some(resolution),
            fallback_resolution: Some(fallback),
            ..Default::default()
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
    fn default_preferences_favour_an_efficient_encode_over_a_bloated_remux() {
        let policy = wanted(1080, 720);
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
    fn wanting_remux_first_prefers_the_disc_copy_with_lossless_audio() {
        let mut policy = wanted(2160, 2160);
        policy.preferences = ReleasePreferences::only(&[
            ReleaseFeature::Remux,
            ReleaseFeature::LosslessAudio,
            ReleaseFeature::Hdr,
        ]);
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
    fn the_order_of_wanted_features_decides_between_them() {
        let hdr = release(
            "Movie.2026.2160p.WEB-DL.DDP5.1.HDR.x265-GRP",
            20.0,
            "English",
        );
        let av1 = release("Movie.2026.2160p.WEB-DL.DDP5.1.AV1-GRP", 20.0, "English");
        let mut policy = wanted(2160, 1080);
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::Hdr, ReleaseFeature::Av1]);
        assert!(rate(&hdr, &policy, 100).score() > rate(&av1, &policy, 100).score());
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::Av1, ReleaseFeature::Hdr]);
        assert!(rate(&av1, &policy, 100).score() > rate(&hdr, &policy, 100).score());
        policy.preferences = ReleasePreferences::only(&[]);
        assert_eq!(
            rate(&av1, &policy, 100).score(),
            rate(&hdr, &policy, 100).score()
        );
    }

    #[test]
    fn wanted_features_lose_weight_by_rank_and_unwanted_ones_count_nothing() {
        let policy = ReleasePolicy {
            preferences: ReleasePreferences::only(&[
                ReleaseFeature::Hdr,
                ReleaseFeature::Hevc,
                ReleaseFeature::Bluray,
            ]),
            ..wanted(2160, 2160)
        };
        let weights = Weights::new(&policy);
        assert_eq!(
            weights
                .ranked
                .iter()
                .map(|(_, points)| *points)
                .collect::<Vec<_>>(),
            vec![200, 150, 113]
        );
        assert_eq!(weights.of(ReleaseFeature::Av1), None);
    }

    #[test]
    fn dolby_vision_without_hdr10_is_avoided_unless_wanted() {
        let item = release(
            "Movie.2026.2160p.WEB-DL.DDP5.1.DV.H.265-GRP",
            20.0,
            "English",
        );
        let plain = rate(&item, &wanted(2160, 2160), 100);
        assert!(
            plain
                .lines
                .iter()
                .any(|line| line.code == "dolby_vision_without_hdr10")
        );
        let mut policy = wanted(2160, 2160);
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::DolbyVision]);
        let liked = rate(&item, &policy, 100);
        assert!(
            liked
                .lines
                .iter()
                .any(|line| line.code == "feature_dolby_vision")
        );
    }

    #[test]
    fn rejects_resolutions_outside_wanted_and_fallback() {
        let policy = wanted(1080, 720);
        assert!(
            rate(
                &release("Movie.2026.2160p.WEB-DL.x265-GRP", 12.0, "English"),
                &policy,
                100
            )
            .rejections
            .contains(&"above_wanted_resolution")
        );
        assert!(
            rate(
                &release("Movie.2026.480p.WEB-DL.x264-GRP", 1.0, "English"),
                &policy,
                100
            )
            .rejections
            .contains(&"below_fallback_resolution")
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
        let strict = wanted(2160, 2160);
        assert!(
            rate(
                &release("Movie.2026.1080p.BluRay.x265-GRP", 6.0, "English"),
                &strict,
                100
            )
            .rejections
            .contains(&"below_fallback_resolution")
        );
        assert!(
            rate(
                &release("Movie.2026.x265-GRP", 6.0, "English"),
                &strict,
                100
            )
            .rejections
            .contains(&"resolution_unknown")
        );
    }

    #[test]
    fn fallback_releases_are_accepted_but_rank_below_the_wanted_quality() {
        let policy = wanted(1080, 720);
        let fallback = rate(
            &release("Movie.2026.720p.WEB-DL.x264-GRP", 2.0, "English"),
            &policy,
            100,
        );
        let target = rate(
            &release("Movie.2026.1080p.WEB-DL.x264-GRP", 5.0, "English"),
            &policy,
            100,
        );
        assert!(fallback.rejections.is_empty());
        assert!(
            fallback
                .lines
                .iter()
                .any(|line| line.code == "resolution_fallback")
        );
        assert!(target.score() > fallback.score());
    }

    #[test]
    fn dub_only_release_loses_to_the_original_language_cut() {
        let policy = wanted(1080, 720);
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
        let policy = wanted(1080, 720);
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
                .contains(&"below_fallback_resolution")
        );
        assert!(
            judge(None)
                .rejections
                .contains(&"below_fallback_resolution")
        );
    }

    #[test]
    fn dual_audio_beats_a_better_encoded_german_only_release() {
        let policy = ReleasePolicy {
            language: Some("de".into()),
            ..wanted(1080, 720)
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
    fn upgrades_need_a_higher_resolution_or_a_clearly_better_release() {
        let context = |policy| Context {
            policy,
            original_language: Some("en"),
            runtime_minutes: Some(100),
            title_year: Some(2020),
            pack_fit: PackFit::NotApplicable,
        };
        let plain = wanted(1080, 720);
        let owned = baseline(
            &parse("Movie.2020.720p.WEB-DL.x264-GRP"),
            gigabytes(3.0),
            &context(&plain),
        );
        assert_eq!(owned.resolution, 720);
        let mut upgrading = wanted(1080, 720);
        upgrading.upgrade = Some(owned);
        let judge = |title: &str, size: f64| {
            let item = release(title, size, "English");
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
            apply(&mut assessment, &item, &context(&upgrading));
            assessment
        };
        assert!(judge("Movie.2020.1080p.WEB-DL.x264-GRP", 6.0).eligible);
        let same = judge("Movie.2020.720p.WEB-DL.x264-OTHER", 3.0);
        assert!(same.reasons.contains(&"not_an_upgrade".to_owned()));
        let better = judge("Movie.2020.720p.BluRay.DDP5.1.HDR.x265-GRP", 3.0);
        assert!(better.eligible, "{:?}", better.reasons);
        let lower = judge("Movie.2020.480p.WEB-DL.x264-GRP", 1.0);
        assert!(!lower.eligible);
    }

    #[test]
    fn owned_files_are_rated_poor_fair_or_good() {
        let mut policy = wanted(1080, 720);
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::Hdr]);
        let rate = |title: &str, size: f64| {
            condition(
                &parse(title),
                gigabytes(size),
                &Context {
                    policy: &policy,
                    original_language: Some("en"),
                    runtime_minutes: Some(100),
                    title_year: Some(2020),
                    pack_fit: PackFit::NotApplicable,
                },
            )
        };
        assert_eq!(
            rate("Movie.2020.720p.BluRay.x264-GRP", 4.0),
            FileCondition::Poor
        );
        assert_eq!(
            rate("Movie.2020.1080p.HDTV.x264-GRP", 6.0),
            FileCondition::Poor
        );
        assert_eq!(
            rate("Movie.2020.1080p.BluRay.x264-GRP", 1.0),
            FileCondition::Poor
        );
        assert_eq!(
            rate("Movie.2020.1080p.BluRay.x264-GRP", 8.0),
            FileCondition::Fair
        );
        assert_eq!(
            rate("Movie.2020.2160p.WEB-DL.HDR.x264-GRP", 30.0),
            FileCondition::Fair
        );
        assert_eq!(
            rate("Movie.2020.1080p.BluRay.HDR.x265-GRP", 6.0),
            FileCondition::Good
        );
    }

    #[test]
    fn season_pack_points_do_not_count_towards_an_upgrade() {
        let context = |policy, pack_fit, runtime_minutes| Context {
            policy,
            original_language: Some("en"),
            runtime_minutes: Some(runtime_minutes),
            title_year: Some(2020),
            pack_fit,
        };
        let mut plain = wanted(1080, 720);
        plain.preferences = ReleasePreferences::only(&[ReleaseFeature::SeasonPacks]);
        let owned = baseline(
            &parse("Show.S01E01.720p.WEB-DL.x264-GRP"),
            gigabytes(0.8),
            &context(&plain, PackFit::NotApplicable, 45),
        );
        let mut upgrading = plain.clone();
        upgrading.upgrade = Some(owned);
        let judge = |title: &str, size: f64| {
            let item = release(title, size, "English");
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
                &context(&upgrading, PackFit::Wanted, 450),
            );
            assessment
        };
        let same = judge("Show.S01.720p.WEB-DL.x264-OTHER", 8.0);
        assert!(same.reasons.contains(&"not_an_upgrade".to_owned()));
        assert!(judge("Show.S01.1080p.WEB-DL.x264-GRP", 16.0).eligible);
    }

    #[test]
    fn untagged_releases_count_as_english_for_english_originals() {
        let policy = wanted(1080, 720);
        let judge = |title: &str, original: &str| {
            let mut item = release(title, 9.0, "");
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
                    original_language: Some(original),
                    runtime_minutes: Some(139),
                    title_year: Some(2022),
                    pack_fit: PackFit::NotApplicable,
                },
            );
            assessment
        };
        let english = judge(
            "Everything.Everywhere.All.at.Once.2022.1080p.BluRay.x264-PiGNUS",
            "en",
        );
        let dubbed = judge(
            "Everything.Everywhere.All.at.Once.2022.POLISH.1080p.BluRay.x264-FLAME",
            "en",
        );
        assert_eq!(english.traits.languages, vec!["en"]);
        assert!(
            english.score > dubbed.score,
            "{} vs {}",
            english.score,
            dubbed.score
        );
        let anime = judge("Spirited.Away.2001.1080p.BluRay.x264-AMIABLE", "ja");
        assert!(anime.traits.languages.is_empty());
    }

    #[test]
    fn german_request_ranks_real_indexer_results_like_the_library() {
        let policy = ReleasePolicy {
            language: Some("de".into()),
            ..wanted(1080, 1080)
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
    fn toggling_a_feature_adds_its_ranked_points_and_hygiene_stays_fixed() {
        let item = release("Movie.2026.1080p.WEB-DL.DDP5.1.H.265-GRP", 4.0, "English");
        let mut policy = wanted(1080, 720);
        policy.preferences = ReleasePreferences::only(&[]);
        let baseline = rate(&item, &policy, 100).score();
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::Hevc]);
        assert_eq!(
            rate(&item, &policy, 100).score(),
            baseline + STRONGEST_FEATURE_POINTS
        );
        let hardcoded = release("Movie.2026.1080p.WEB-DL.HC.x264-GRP", 4.0, "English");
        assert!(
            rate(&hardcoded, &policy, 100)
                .rejections
                .contains(&"hardcoded_subtitles")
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
    fn smaller_files_prefers_the_lighter_healthy_encode() {
        let mut policy = wanted(1080, 720);
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::SmallerFiles]);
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

    #[test]
    fn uncensored_releases_win_when_wanted() {
        let mut policy = wanted(1080, 720);
        policy.preferences = ReleasePreferences::only(&[ReleaseFeature::Uncensored]);
        let uncensored = rate(
            &release(
                "Show.S01E01.Uncensored.1080p.WEB-DL.x264-GRP",
                1.5,
                "Japanese",
            ),
            &policy,
            24,
        );
        let censored = rate(
            &release("Show.S01E01.1080p.WEB-DL.x264-GRP", 1.5, "Japanese"),
            &policy,
            24,
        );
        assert!(uncensored.score() > censored.score());
    }
}
