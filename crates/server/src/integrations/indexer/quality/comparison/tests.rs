use super::super::{Context, PackFit, apply, posted_payload};
use super::baseline;
use crate::integrations::indexer::{
    models::{IndexedRelease, ReleaseAssessment, ReleasePolicy, UpgradeGain},
    release_name::parse,
};
use crate::languages::language_codes;
use crate::wanted::models::{FeatureChoice, ReleaseFeature, ReleasePreferences};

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
        language: (!languages.is_empty()).then(|| languages.into()),
        release_group: None,
        imdb_id: None,
        tmdb_id: None,
        season: None,
        episode: None,
        subtitles: None,
    }
}

fn policy(features: &[ReleaseFeature]) -> ReleasePolicy {
    ReleasePolicy {
        resolution: Some(1080),
        fallback_resolution: Some(720),
        preferences: ReleasePreferences {
            features: features
                .iter()
                .map(|feature| FeatureChoice {
                    feature: *feature,
                    wanted: true,
                })
                .collect(),
            ..ReleasePreferences::default()
        },
        ..Default::default()
    }
}

fn context<'a>(policy: &'a ReleasePolicy, original: &'a str, runtime: u32) -> Context<'a> {
    Context {
        policy,
        original_language: Some(original),
        runtime_minutes: Some(runtime),
        title_year: Some(2020),
        pack_fit: PackFit::NotApplicable,
    }
}

fn owning(policy: &ReleasePolicy, title: &str, size: f64) -> ReleasePolicy {
    let mut traits = parse(title);
    if traits.languages.is_empty() {
        traits.languages = language_codes("English");
    }
    let mut upgrading = policy.clone();
    upgrading.upgrade = Some(baseline(
        &traits,
        gigabytes(size),
        &context(policy, "en", 100),
    ));
    upgrading
}

fn judge(context: &Context<'_>, title: &str, size: f64, languages: &str) -> ReleaseAssessment {
    let item = release(title, size, languages);
    let mut assessment = ReleaseAssessment {
        eligible: true,
        review_required: false,
        score: 0,
        reasons: vec![],
        format: Default::default(),
        traits: parse(title),
        breakdown: vec![],
        coverage: None,
        upgrade: None,
    };
    apply(&mut assessment, &item, context);
    assessment
}

fn gain(assessment: &ReleaseAssessment) -> Option<UpgradeGain> {
    assessment.upgrade.as_ref().and_then(|upgrade| upgrade.gain)
}

#[test]
fn upgrades_need_a_higher_resolution_or_a_clearly_better_release() {
    let plain = policy(&[ReleaseFeature::Hdr, ReleaseFeature::SurroundSound]);
    let upgrading = owning(&plain, "Movie.2020.720p.WEB-DL.x264-GRP", 3.0);
    assert_eq!(upgrading.upgrade.as_ref().unwrap().resolution, 720);
    let context = context(&upgrading, "en", 100);
    let sharper = judge(&context, "Movie.2020.1080p.WEB-DL.x264-GRP", 6.0, "English");
    assert_eq!(gain(&sharper), Some(UpgradeGain::Resolution));
    let same = judge(
        &context,
        "Movie.2020.720p.WEB-DL.x264-OTHER",
        3.0,
        "English",
    );
    assert!(same.reasons.contains(&"upgrade_gain_too_small".to_owned()));
    let better = judge(
        &context,
        "Movie.2020.720p.BluRay.DDP5.1.HDR.x264-GRP",
        3.0,
        "English",
    );
    assert_eq!(
        gain(&better),
        Some(UpgradeGain::Quality),
        "{:?}",
        better.reasons
    );
    let changed: Vec<&str> = better
        .upgrade
        .as_ref()
        .unwrap()
        .changes
        .iter()
        .map(|line| line.code.as_str())
        .collect();
    assert!(
        changed.contains(&"source") && changed.contains(&"feature_hdr"),
        "{changed:?}"
    );
    let lower = judge(&context, "Movie.2020.480p.WEB-DL.x264-GRP", 1.0, "English");
    assert!(!lower.eligible);
}

#[test]
fn a_downloaded_release_is_not_an_upgrade_over_its_own_file() {
    let plain = policy(&[ReleaseFeature::Av1, ReleaseFeature::OriginalAudio]);
    let title = "Borg.McEnroe.2017.German.DL.AC3.1080p.BluRay.x265-FuN";
    let probe = serde_json::json!({"streams": [
        {"codec_type": "video", "codec_name": "hevc", "width": 1920, "height": 1080},
        {"codec_type": "audio", "codec_name": "ac3", "channels": 6, "tags": {"language": "ger"}},
        {"codec_type": "audio", "codec_name": "ac3", "channels": 6, "tags": {"language": "eng"}}
    ]});
    let file = crate::acquisition_import::naming::file_traits(title, &probe, Some(1080));
    let mut upgrading = plain.clone();
    upgrading.upgrade = Some(baseline(
        &file,
        posted_payload(gigabytes(1.8)),
        &context(&plain, "sv", 108),
    ));
    let assessment = judge(&context(&upgrading, "sv", 108), title, 1.8, "");
    assert!(
        assessment
            .reasons
            .contains(&"upgrade_gain_too_small".to_owned()),
        "{:?}",
        assessment.upgrade
    );
}

#[test]
fn upgrades_keep_wanted_languages() {
    let mut preferring = policy(&[ReleaseFeature::Av1, ReleaseFeature::OriginalAudio]);
    preferring.preferences.preferred_languages = vec!["en".into(), "de".into()];
    let upgrading = owning(
        &preferring,
        "Movie.2020.German.DL.1080p.BluRay.x265-GRP",
        6.0,
    );
    assert_eq!(
        upgrading.upgrade.as_ref().unwrap().languages,
        vec!["de", "en"]
    );
    let context = context(&upgrading, "en", 100);
    let english_only = judge(&context, "Movie.2020.2160p.BluRay.x265-GRP", 6.0, "English");
    assert!(
        english_only
            .reasons
            .contains(&"upgrade_drops_language".to_owned())
    );
    let sharper = judge(
        &context,
        "Movie.2020.German.DL.2160p.BluRay.x265-GRP",
        6.0,
        "German",
    );
    assert_eq!(
        gain(&sharper),
        Some(UpgradeGain::Resolution),
        "{:?}",
        sharper.reasons
    );
}

#[test]
fn a_wanted_newer_codec_upgrades_when_it_needs_clearly_less_space() {
    let efficient = policy(&[
        ReleaseFeature::Av1,
        ReleaseFeature::Hdr,
        ReleaseFeature::Hevc,
    ]);
    let upgrading = owning(&efficient, "Movie.2020.1080p.BluRay.DTS.x264-GRP", 12.0);
    let context = context(&upgrading, "en", 100);
    let av1 = judge(
        &context,
        "Movie.2020.1080p.BluRay.DTS.AV1-GRP",
        5.0,
        "English",
    );
    assert_eq!(
        gain(&av1),
        Some(UpgradeGain::Efficiency),
        "{:?}",
        av1.upgrade
    );
    assert!(av1.upgrade.as_ref().unwrap().bitrate_percent.unwrap() < 50);
    let hevc = judge(
        &context,
        "Movie.2020.1080p.BluRay.DTS.x265-GRP",
        6.0,
        "English",
    );
    assert_eq!(
        gain(&hevc),
        Some(UpgradeGain::Efficiency),
        "{:?}",
        hevc.upgrade
    );
    let barely_smaller = judge(
        &context,
        "Movie.2020.1080p.BluRay.DTS.x265-GRP",
        11.5,
        "English",
    );
    assert!(
        barely_smaller
            .reasons
            .contains(&"upgrade_gain_too_small".to_owned())
    );
    let starved = judge(
        &context,
        "Movie.2020.1080p.WEBRip.AAC.2.0.AV1-GRP",
        1.0,
        "English",
    );
    assert_ne!(gain(&starved), Some(UpgradeGain::Efficiency));
    let unwanted = policy(&[ReleaseFeature::Hdr]);
    let upgrading = owning(&unwanted, "Movie.2020.1080p.BluRay.DTS.x264-GRP", 12.0);
    let plain = judge(
        &Context {
            policy: &upgrading,
            ..context
        },
        "Movie.2020.1080p.BluRay.DTS.AV1-GRP",
        5.0,
        "English",
    );
    assert!(plain.reasons.contains(&"upgrade_gain_too_small".to_owned()));
}

#[test]
fn efficiency_upgrades_keep_dynamic_range_and_never_repeat() {
    let efficient = policy(&[ReleaseFeature::Av1, ReleaseFeature::Hevc]);
    let hdr = owning(&efficient, "Movie.2020.1080p.BluRay.HDR.DTS.x264-GRP", 12.0);
    let losing = judge(
        &context(&hdr, "en", 100),
        "Movie.2020.1080p.BluRay.DTS.AV1-GRP",
        5.0,
        "English",
    );
    assert!(
        losing
            .reasons
            .contains(&"upgrade_gain_too_small".to_owned())
    );
    let owned_av1 = owning(&efficient, "Movie.2020.1080p.BluRay.DTS.AV1-GRP", 6.0);
    let again = judge(
        &context(&owned_av1, "en", 100),
        "Movie.2020.1080p.BluRay.DTS.AV1-OTHER",
        3.5,
        "English",
    );
    assert!(again.reasons.contains(&"upgrade_gain_too_small".to_owned()));
}

#[test]
fn season_pack_points_do_not_count_towards_an_upgrade() {
    let packs = policy(&[ReleaseFeature::SeasonPacks]);
    let mut traits = parse("Show.S01E01.720p.WEB-DL.x264-GRP");
    traits.languages = language_codes("English");
    let mut upgrading = packs.clone();
    upgrading.upgrade = Some(baseline(
        &traits,
        gigabytes(0.8),
        &context(&packs, "en", 45),
    ));
    let pack = Context {
        pack_fit: PackFit::Wanted,
        ..context(&upgrading, "en", 450)
    };
    let same = judge(&pack, "Show.S01.720p.WEB-DL.x264-OTHER", 8.0, "English");
    assert!(same.reasons.contains(&"upgrade_gain_too_small".to_owned()));
    assert!(same.upgrade.as_ref().unwrap().bitrate_percent.is_some());
    let sharper = judge(&pack, "Show.S01.1080p.WEB-DL.x264-GRP", 16.0, "English");
    assert!(sharper.eligible, "{:?}", sharper.reasons);
}
