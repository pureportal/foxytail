use super::{
    models::{IndexedRelease, ReleaseAssessment, ReleaseFormat, ReleasePolicy, TraitPreferences},
    release_name::{self, ReleaseTraits},
};
use anyhow::{Result, ensure};

impl ReleasePolicy {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.min_size.is_none_or(|n| n > 0 && n <= i64::MAX as u64)
                && self.max_size.is_none_or(|n| n > 0 && n <= i64::MAX as u64),
            "Invalid release size policy"
        );
        ensure!(
            self.min_size.zip(self.max_size).is_none_or(|(a, b)| a <= b),
            "Invalid release size range"
        );
        ensure!(
            self.target_resolution
                .is_none_or(|value| matches!(value, 720 | 1080 | 2160)),
            "Invalid target resolution"
        );
        ensure!(
            self.language
                .as_ref()
                .is_none_or(|v| !v.is_empty() && v.len() <= 80 && !v.chars().any(char::is_control)),
            "Invalid language"
        );
        ensure!(
            self.accepted_resolutions
                .iter()
                .all(|value| matches!(value, 480 | 576 | 720 | 1080 | 2160)),
            "Invalid accepted resolution"
        );
        for limit in [self.min_gb_per_hour, self.max_gb_per_hour]
            .into_iter()
            .flatten()
        {
            ensure!(limit.is_finite() && limit > 0.0, "Invalid size per hour");
        }
        ensure!(
            self.min_gb_per_hour
                .zip(self.max_gb_per_hour)
                .is_none_or(|(a, b)| a <= b),
            "Invalid size per hour range"
        );
        ensure!(self.wait_hours <= 720, "Invalid waiting time");
        for score in [self.minimum_score, self.wait_bypass_score]
            .into_iter()
            .flatten()
        {
            ensure!((-10000..=10000).contains(&score), "Invalid score limit");
        }
        validate_preferences(&self.preferences)?;
        super::rules::validate(&self.rules)?;
        for values in [
            &self.required_words,
            &self.excluded_words,
            &self.preferred_groups,
            &self.blocked_groups,
            &self.preferred_languages,
        ] {
            ensure!(
                values.len() <= 20
                    && values.iter().all(|v| !v.trim().is_empty()
                        && v.len() <= 100
                        && !v.chars().any(char::is_control)),
                "Invalid release preferences"
            );
        }
        Ok(())
    }
}

fn validate_preferences(preferences: &TraitPreferences) -> Result<()> {
    for (values, known) in [
        (
            &preferences.source,
            &[
                "remux",
                "bluray",
                "web_dl",
                "web_rip",
                "hdtv",
                "dvd",
                "pre_release",
                "unknown",
            ][..],
        ),
        (
            &preferences.codec,
            &["av1", "hevc", "avc", "vc1", "mpeg2", "unknown"][..],
        ),
        (
            &preferences.hdr,
            &[
                "sdr",
                "hlg",
                "hdr10",
                "hdr10_plus",
                "dolby_vision",
                "dolby_vision_hdr",
                "dolby_vision_hdr10_plus",
            ][..],
        ),
        (
            &preferences.audio,
            &[
                "true_hd_atmos",
                "dts_x",
                "true_hd",
                "dts_hd_ma",
                "flac",
                "lpcm",
                "e_ac3_atmos",
                "dts_hd",
                "e_ac3",
                "dts",
                "ac3",
                "opus",
                "aac",
                "mp3",
                "unknown",
            ][..],
        ),
        (
            &preferences.extras,
            &[
                "disc_image",
                "three_d",
                "hardcoded",
                "poor_audio",
                "upscaled",
                "subtitled",
                "dual_audio",
                "dub_only",
            ][..],
        ),
    ] {
        ensure!(
            values.keys().all(|key| known.contains(&key.as_str())),
            "Unknown release preference"
        );
    }
    Ok(())
}

pub(super) fn tokens(title: &str) -> Vec<String> {
    title
        .split(|c: char| !c.is_alphanumeric())
        .filter(|v| !v.is_empty())
        .map(str::to_lowercase)
        .collect()
}

pub(super) fn contains(title: &[String], pattern: &str) -> bool {
    let words = tokens(pattern);
    !words.is_empty() && title.windows(words.len()).any(|v| v == words)
}

fn language_matches(
    requested: &str,
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    original_language: Option<&str>,
) -> bool {
    let wanted = release_name::language_codes(requested);
    let claimed = release.language.as_deref().unwrap_or("");
    if wanted.is_empty() {
        return claimed.eq_ignore_ascii_case(requested.trim());
    }
    let offered = release_name::language_codes(claimed);
    wanted.iter().all(|code| {
        offered.contains(code)
            || traits.languages.contains(code)
            || (traits.includes_original && original_language == Some(code.as_str()))
    })
}

pub(super) fn assess(
    release: &IndexedRelease,
    policy: &ReleasePolicy,
    categories: &[u32],
    original_language: Option<&str>,
) -> ReleaseAssessment {
    let title = tokens(&release.title);
    let formats = [
        ("flac", ReleaseFormat::Flac),
        ("mp3", ReleaseFormat::Mp3),
        ("720p", ReleaseFormat::Video720p),
        ("1080p", ReleaseFormat::Video1080p),
        ("2160p", ReleaseFormat::Video2160p),
    ];
    let matched: Vec<_> = formats
        .into_iter()
        .filter(|(word, _)| contains(&title, word))
        .collect();
    let format = if matched.len() == 1 {
        matched[0].1.clone()
    } else {
        ReleaseFormat::Any
    };
    let traits = release_name::parse(&release.title);
    let mut assessment = ReleaseAssessment {
        eligible: true,
        review_required: true,
        score: 0,
        reasons: vec!["identity_requires_review".into()],
        format,
        traits: traits.clone(),
        breakdown: Vec::new(),
        coverage: None,
    };
    let group = release.release_group.as_deref().or(traits.group.as_deref());
    let mut reject = |reason: &str| {
        assessment.eligible = false;
        assessment.reasons.push(reason.into());
    };
    if !release.categories.iter().any(|id| categories.contains(id)) {
        reject("category_mismatch");
    }
    if release.inner_archive {
        reject("inner_archive_requires_review");
    }
    if release.passworded {
        reject("password_required");
    }
    if group.is_some_and(|group| {
        policy
            .blocked_groups
            .iter()
            .any(|blocked| blocked.trim().eq_ignore_ascii_case(group))
    }) {
        reject("blocked_group");
    }
    if policy.min_size.is_some_and(|n| release.size < n) {
        reject("below_minimum_size");
    }
    if policy.max_size.is_some_and(|n| release.size > n) {
        reject("above_maximum_size");
    }
    if policy.format != ReleaseFormat::Any && policy.format != assessment.format {
        reject("format_mismatch");
    }
    if policy
        .language
        .as_ref()
        .is_some_and(|requested| !language_matches(requested, release, &traits, original_language))
    {
        reject("language_mismatch");
    }
    if policy
        .required_words
        .iter()
        .any(|word| !contains(&title, word))
    {
        reject("required_words_missing");
    }
    if policy
        .excluded_words
        .iter()
        .any(|word| contains(&title, word))
    {
        reject("excluded_words_present");
    }
    if policy.format != ReleaseFormat::Any && policy.format == assessment.format {
        assessment.score += 100;
        assessment.reasons.push("preferred_format".into());
    }
    if policy.language.is_some() && !assessment.reasons.iter().any(|r| r == "language_mismatch") {
        assessment.score += 25;
        assessment.reasons.push("preferred_language".into());
    }
    if !policy.required_words.is_empty()
        && !assessment
            .reasons
            .iter()
            .any(|r| r == "required_words_missing")
    {
        assessment.score += 20;
        assessment.reasons.push("required_words_matched".into());
    }
    if group.is_some_and(|group| {
        policy
            .preferred_groups
            .iter()
            .any(|v| v.trim().eq_ignore_ascii_case(group))
    }) {
        assessment.score += 80;
        assessment.reasons.push("preferred_group".into());
    }
    assessment
}

#[cfg(test)]
mod tests {
    use super::*;
    fn release() -> IndexedRelease {
        IndexedRelease {
            title: "Artist.Album.2026.FLAC-TEAM".into(),
            size: 1024,
            published_at: None,
            categories: vec![3040],
            passworded: false,
            inner_archive: false,
            language: Some("en".into()),
            release_group: Some("TEAM".into()),
            imdb_id: None,
            tmdb_id: None,
            season: None,
            episode: None,
            subtitles: None,
        }
    }

    #[test]
    fn ranks_explicit_claims_and_rejects_unconfirmed_policy_fields() {
        let policy = ReleasePolicy {
            format: ReleaseFormat::Flac,
            min_size: Some(1024),
            max_size: Some(1024),
            language: Some("en".into()),
            required_words: vec!["Artist Album".into()],
            preferred_groups: vec!["team".into()],
            ..Default::default()
        };
        let result = assess(&release(), &policy, &[3000, 3040], None);
        assert!(result.eligible);
        assert_eq!(result.score, 225);
        assert!(result.reasons.contains(&"identity_requires_review".into()));
        let mut wrong = release();
        wrong.language = None;
        wrong.passworded = true;
        wrong.categories = vec![2040];
        let rejected = assess(&wrong, &policy, &[3000, 3040], None);
        assert!(!rejected.eligible);
        for code in [
            "language_mismatch",
            "category_mismatch",
            "password_required",
        ] {
            assert!(rejected.reasons.contains(&code.into()));
        }
        assert!(
            !assess(
                &release(),
                &ReleasePolicy {
                    required_words: vec!["art".into()],
                    ..Default::default()
                },
                &[3040],
                None
            )
            .eligible
        );
    }

    #[test]
    fn requested_languages_come_from_release_details_and_dual_audio() {
        let german = ReleasePolicy {
            language: Some("de".into()),
            ..Default::default()
        };
        let both = ReleasePolicy {
            language: Some("de,en".into()),
            ..Default::default()
        };
        let mut item = release();
        item.language = None;
        item.categories = vec![2040];
        item.title = "Die.Nacht.1968.German.DL.1080p.BluRay.x264-GRP".into();
        assert!(assess(&item, &german, &[2040], Some("en")).eligible);
        assert!(assess(&item, &both, &[2040], Some("en")).eligible);
        assert!(!assess(&item, &both, &[2040], Some("ko")).eligible);
        item.title = "The.German.Doctor.2013.1080p.BluRay.x264-GRP".into();
        assert!(!assess(&item, &german, &[2040], Some("en")).eligible);
    }

    #[test]
    fn validates_profiles_and_does_not_invent_quality_for_ambiguous_titles() {
        assert!(
            ReleasePolicy {
                min_size: Some(10),
                max_size: Some(9),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            ReleasePolicy {
                required_words: vec!["...".into()],
                ..Default::default()
            }
            .validate()
            .is_ok()
        );
        let mut ambiguous = release();
        ambiguous.title.push_str(" MP3");
        assert!(
            !assess(
                &ambiguous,
                &ReleasePolicy {
                    format: ReleaseFormat::Flac,
                    ..Default::default()
                },
                &[3040],
                None
            )
            .eligible
        );
    }
}
