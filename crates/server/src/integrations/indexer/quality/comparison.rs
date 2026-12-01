use super::{
    Context, PackFit, Verdict, Weights, assess, feature_code, merged, posted_payload, verdict,
};
use crate::integrations::indexer::{
    models::{IndexedRelease, ScoreLine, UpgradeBaseline, UpgradeComparison, UpgradeGain},
    release_name::{ReleaseCodec, ReleaseHdr, ReleaseTraits},
};
use crate::languages::language_codes;
use crate::wanted::models::{ReleaseFeature, resolution_class};

const UPGRADE_MARGIN: i32 = 100;
const EFFICIENCY_TOLERANCE: i32 = 40;
const EFFICIENT_BITRATE_PERCENT: u32 = 80;
const EFFICIENCY_FEATURES: [ReleaseFeature; 3] = [
    ReleaseFeature::Av1,
    ReleaseFeature::Hevc,
    ReleaseFeature::SmallerFiles,
];

fn quality_lines(verdict: &Verdict) -> Vec<ScoreLine> {
    verdict
        .lines
        .iter()
        .filter(|line| {
            !EFFICIENCY_FEATURES
                .iter()
                .any(|feature| line.code == feature_code(*feature))
        })
        .cloned()
        .collect()
}

fn codec_generation(codec: ReleaseCodec) -> u8 {
    match codec {
        ReleaseCodec::Unknown => 0,
        ReleaseCodec::Mpeg2 | ReleaseCodec::Vc1 | ReleaseCodec::Avc => 1,
        ReleaseCodec::Hevc => 2,
        ReleaseCodec::Av1 => 3,
    }
}

fn dynamic_range(hdr: ReleaseHdr) -> u8 {
    match hdr {
        ReleaseHdr::Sdr => 0,
        ReleaseHdr::Hlg | ReleaseHdr::Hdr10 | ReleaseHdr::DolbyVision => 1,
        ReleaseHdr::Hdr10Plus | ReleaseHdr::DolbyVisionHdr | ReleaseHdr::DolbyVisionHdr10Plus => 2,
    }
}

fn bitrate_kbps(bytes: u64, runtime_minutes: Option<u32>) -> Option<u32> {
    let minutes = runtime_minutes.filter(|minutes| *minutes > 0)?;
    u32::try_from(bytes.saturating_mul(8) / (u64::from(minutes) * 60) / 1000).ok()
}

fn kept_languages(traits: &ReleaseTraits, context: &Context<'_>) -> Vec<String> {
    let policy = context.policy;
    let mut wanted: Vec<String> = policy
        .preferences
        .preferred_languages
        .iter()
        .chain(policy.language.iter())
        .flat_map(|language| language_codes(language))
        .collect();
    wanted.extend(context.original_language.map(str::to_owned));
    traits
        .languages
        .iter()
        .filter(|code| wanted.contains(code))
        .cloned()
        .collect()
}

pub(in crate::integrations::indexer) fn baseline(
    traits: &ReleaseTraits,
    size: u64,
    context: &Context<'_>,
) -> UpgradeBaseline {
    let traits = merged(traits, None, context);
    let breakdown = quality_lines(&verdict(None, size, &traits, context));
    UpgradeBaseline {
        resolution: traits.resolution.map_or(0, resolution_class),
        score: breakdown.iter().map(|line| line.points).sum(),
        languages: kept_languages(&traits, context),
        codec: traits.codec,
        hdr: traits.hdr,
        bitrate_kbps: bitrate_kbps(size, context.runtime_minutes),
        breakdown,
    }
}

fn changes(owned: &[ScoreLine], offered: &[ScoreLine]) -> Vec<ScoreLine> {
    let points = |lines: &[ScoreLine], code: &str| -> i32 {
        lines
            .iter()
            .filter(|line| line.code == code)
            .map(|line| line.points)
            .sum()
    };
    let mut codes: Vec<&str> = Vec::new();
    for line in offered.iter().chain(owned) {
        if !codes.contains(&line.code.as_str()) {
            codes.push(&line.code);
        }
    }
    codes
        .into_iter()
        .map(|code| ScoreLine {
            code: code.to_owned(),
            points: points(offered, code) - points(owned, code),
            label: None,
        })
        .filter(|line| line.points != 0)
        .collect()
}

fn efficient(
    traits: &ReleaseTraits,
    verdict: &Verdict,
    comparison: &UpgradeComparison,
    baseline: &UpgradeBaseline,
    context: &Context<'_>,
) -> bool {
    let weights = Weights::new(context.policy);
    let wanted = match traits.codec {
        ReleaseCodec::Av1 => weights.of(ReleaseFeature::Av1),
        ReleaseCodec::Hevc => weights.of(ReleaseFeature::Hevc),
        _ => None,
    };
    wanted.is_some()
        && codec_generation(traits.codec) > codec_generation(baseline.codec)
        && dynamic_range(traits.hdr) >= dynamic_range(baseline.hdr)
        && comparison.points >= -EFFICIENCY_TOLERANCE
        && comparison
            .bitrate_percent
            .is_some_and(|percent| percent <= EFFICIENT_BITRATE_PERCENT)
        && verdict
            .lines
            .iter()
            .any(|line| line.code == "bitrate_healthy")
}

pub(super) fn compare(
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    context: &Context<'_>,
    baseline: &UpgradeBaseline,
) -> (UpgradeComparison, Option<&'static str>) {
    let single = Context {
        pack_fit: PackFit::NotApplicable,
        ..*context
    };
    let verdict = assess(release, traits, &single);
    let lines = quality_lines(&verdict);
    let bitrate = bitrate_kbps(posted_payload(release.size), context.runtime_minutes);
    let mut comparison = UpgradeComparison {
        gain: None,
        points: lines.iter().map(|line| line.points).sum::<i32>() - baseline.score,
        bitrate_percent: bitrate
            .zip(baseline.bitrate_kbps.filter(|owned| *owned > 0))
            .map(|(offered, owned)| offered.saturating_mul(100) / owned),
        changes: changes(&baseline.breakdown, &lines),
    };
    let resolution = traits.resolution.map_or(0, resolution_class);
    let keeps_languages = baseline
        .languages
        .iter()
        .all(|code| traits.languages.contains(code));
    let shortfall = if !keeps_languages {
        Some("upgrade_drops_language")
    } else if resolution > baseline.resolution {
        comparison.gain = Some(UpgradeGain::Resolution);
        None
    } else if resolution < baseline.resolution {
        Some("upgrade_lower_resolution")
    } else if comparison.points >= UPGRADE_MARGIN {
        comparison.gain = Some(UpgradeGain::Quality);
        None
    } else if efficient(traits, &verdict, &comparison, baseline, context) {
        comparison.gain = Some(UpgradeGain::Efficiency);
        None
    } else {
        Some("upgrade_gain_too_small")
    };
    (comparison, shortfall)
}

#[cfg(test)]
mod tests;
