use super::{
    models::{IndexedRelease, ReleaseAssessment, ReleaseFormat, ReleasePolicy},
    release_name::{self, ReleaseTraits},
};
use crate::wanted::models::RESOLUTIONS;
use anyhow::{Result, ensure};

impl ReleasePolicy {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.resolution
                .into_iter()
                .chain(self.fallback_resolution)
                .all(|value| RESOLUTIONS.contains(&value)),
            "Invalid resolution"
        );
        ensure!(
            self.resolution
                .zip(self.fallback_resolution)
                .is_none_or(|(wanted, fallback)| fallback <= wanted),
            "Invalid fallback resolution"
        );
        ensure!(
            self.fallback_resolution.is_none() || self.resolution.is_some(),
            "Fallback without a wanted resolution"
        );
        ensure!(self.fallback_after_hours <= 720, "Invalid waiting time");
        ensure!(
            self.language
                .as_ref()
                .is_none_or(|v| !v.is_empty() && v.len() <= 80 && !v.chars().any(char::is_control)),
            "Invalid language"
        );
        self.preferences.validate()
    }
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
    let wanted = crate::languages::language_codes(requested);
    let claimed = release.language.as_deref().unwrap_or("");
    if wanted.is_empty() {
        return claimed.eq_ignore_ascii_case(requested.trim());
    }
    let offered = crate::languages::language_codes(claimed);
    wanted.iter().all(|code| {
        offered.contains(code)
            || traits.languages.contains(code)
            || release_name::marked_original(traits, original_language) == Some(code.as_str())
    })
}

pub(super) fn assess(
    release: &IndexedRelease,
    policy: &ReleasePolicy,
    categories: &[u32],
    original_language: Option<&str>,
) -> ReleaseAssessment {
    let title = tokens(&release.title);
    let formats = [("flac", ReleaseFormat::Flac), ("mp3", ReleaseFormat::Mp3)];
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
        upgrade: None,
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
    let preferences = &policy.preferences;
    if group.is_some_and(|group| {
        preferences
            .blocked_groups
            .iter()
            .any(|blocked| blocked.trim().eq_ignore_ascii_case(group))
    }) {
        reject("blocked_group");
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
    if preferences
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
    if group.is_some_and(|group| {
        preferences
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
        let mut policy = ReleasePolicy {
            format: ReleaseFormat::Flac,
            language: Some("en".into()),
            ..Default::default()
        };
        policy.preferences.preferred_groups = vec!["team".into()];
        let result = assess(&release(), &policy, &[3000, 3040], None);
        assert!(result.eligible);
        assert_eq!(result.score, 205);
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
        let mut excluded = ReleasePolicy::default();
        excluded.preferences.excluded_words = vec!["album".into()];
        assert!(!assess(&release(), &excluded, &[3040], None).eligible);
        let mut blocked = ReleasePolicy::default();
        blocked.preferences.blocked_groups = vec!["Team".into()];
        assert!(!assess(&release(), &blocked, &[3040], None).eligible);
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
        item.title = "The.German.Lighthouse.2013.1080p.BluRay.x264-GRP".into();
        assert!(!assess(&item, &german, &[2040], Some("en")).eligible);
    }

    #[test]
    fn validates_resolutions_and_does_not_invent_quality_for_ambiguous_titles() {
        assert!(
            ReleasePolicy {
                resolution: Some(720),
                fallback_resolution: Some(1080),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            ReleasePolicy {
                resolution: Some(1440),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            ReleasePolicy {
                resolution: Some(2160),
                fallback_resolution: Some(480),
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
