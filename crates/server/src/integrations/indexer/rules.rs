use super::{
    models::{IndexedRelease, ReleaseAssessment, ScoreLine},
    release_name::ReleaseTraits,
};
use anyhow::{Result, ensure};
use chrono::{DateTime, Utc};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

const REGEX_SIZE_LIMIT: usize = 256 * 1024;

fn enabled_by_default() -> bool {
    true
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RuleField {
    Title,
    Group,
    Service,
    Source,
    Codec,
    Hdr,
    Audio,
    Channels,
    Resolution,
    Language,
    Edition,
    SizeGb,
    AgeHours,
}

impl RuleField {
    fn numeric(self) -> bool {
        matches!(self, Self::Resolution | Self::SizeGb | Self::AgeHours)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RuleOperator {
    Contains,
    NotContains,
    Is,
    IsNot,
    AtLeast,
    AtMost,
    Matches,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RuleCondition {
    pub field: RuleField,
    pub operator: RuleOperator,
    pub value: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum RuleAction {
    Score { points: i32 },
    Reject,
    Review,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionRule {
    pub name: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
    pub conditions: Vec<RuleCondition>,
    pub action: RuleAction,
}

fn pattern(value: &str) -> Result<Regex, regex::Error> {
    RegexBuilder::new(value)
        .case_insensitive(true)
        .size_limit(REGEX_SIZE_LIMIT)
        .build()
}

pub(super) fn validate(rules: &[DecisionRule]) -> Result<()> {
    ensure!(rules.len() <= 50, "Too many decision rules");
    for rule in rules {
        ensure!(
            !rule.name.trim().is_empty()
                && rule.name.len() <= 80
                && !rule.name.chars().any(char::is_control),
            "Invalid rule name"
        );
        ensure!(
            !rule.conditions.is_empty() && rule.conditions.len() <= 10,
            "A rule needs one to ten conditions"
        );
        if let RuleAction::Score { points } = rule.action {
            ensure!((-1000..=1000).contains(&points), "Invalid rule points");
        }
        for condition in &rule.conditions {
            ensure!(
                !condition.value.trim().is_empty()
                    && condition.value.len() <= 200
                    && !condition.value.chars().any(char::is_control),
                "Invalid rule value"
            );
            match condition.operator {
                RuleOperator::AtLeast | RuleOperator::AtMost => {
                    ensure!(condition.field.numeric(), "This field has no numeric value");
                    let number: f64 = condition.value.trim().parse()?;
                    ensure!(number.is_finite(), "Invalid rule number");
                }
                RuleOperator::Matches => {
                    pattern(&condition.value)?;
                }
                _ => {}
            }
        }
    }
    Ok(())
}

pub(crate) struct CompiledRules<'a> {
    rules: Vec<(&'a DecisionRule, Vec<Option<Regex>>)>,
}

impl<'a> CompiledRules<'a> {
    pub(crate) fn new(rules: &'a [DecisionRule]) -> Self {
        Self {
            rules: rules
                .iter()
                .filter(|rule| rule.enabled)
                .map(|rule| {
                    let patterns = rule
                        .conditions
                        .iter()
                        .map(|condition| {
                            (condition.operator == RuleOperator::Matches)
                                .then(|| pattern(&condition.value).ok())
                                .flatten()
                        })
                        .collect();
                    (rule, patterns)
                })
                .collect(),
        }
    }

    pub(crate) fn apply(
        &self,
        assessment: &mut ReleaseAssessment,
        release: &IndexedRelease,
        now: DateTime<Utc>,
    ) {
        let traits = assessment.traits.clone();
        for (rule, patterns) in &self.rules {
            let matched = rule
                .conditions
                .iter()
                .zip(patterns)
                .all(|(condition, compiled)| {
                    holds(condition, compiled.as_ref(), release, &traits, now)
                });
            if !matched {
                continue;
            }
            match rule.action {
                RuleAction::Score { points } => {
                    assessment.score += points;
                    assessment.breakdown.push(ScoreLine {
                        code: "rule".into(),
                        points,
                        label: Some(rule.name.clone()),
                    });
                }
                RuleAction::Reject => {
                    assessment.eligible = false;
                    assessment
                        .reasons
                        .push(format!("rule_rejected:{}", rule.name));
                }
                RuleAction::Review => {
                    assessment.review_required = true;
                    assessment
                        .reasons
                        .push(format!("rule_review:{}", rule.name));
                }
            }
        }
    }
}

fn enum_name<T: Serialize>(value: &T) -> Option<String> {
    serde_json::to_value(value)
        .ok()?
        .as_str()
        .map(str::to_owned)
}

fn texts(field: RuleField, release: &IndexedRelease, traits: &ReleaseTraits) -> Vec<String> {
    let single = |value: Option<String>| value.into_iter().collect::<Vec<_>>();
    match field {
        RuleField::Title => vec![release.title.clone()],
        RuleField::Group => single(release.release_group.clone().or(traits.group.clone())),
        RuleField::Service => single(traits.service.clone()),
        RuleField::Source => single(enum_name(&traits.source)),
        RuleField::Codec => single(enum_name(&traits.codec)),
        RuleField::Hdr => single(enum_name(&traits.hdr)),
        RuleField::Audio => single(enum_name(&traits.audio)),
        RuleField::Channels => single(traits.channels.clone()),
        RuleField::Language => traits.languages.clone(),
        RuleField::Edition => single(traits.edition.clone()),
        RuleField::Resolution => single(traits.resolution.map(|value| value.to_string())),
        RuleField::SizeGb | RuleField::AgeHours => Vec::new(),
    }
}

fn number(
    field: RuleField,
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    now: DateTime<Utc>,
) -> Option<f64> {
    match field {
        RuleField::Resolution => traits.resolution.map(f64::from),
        RuleField::SizeGb => Some(release.size as f64 / 1_000_000_000.0),
        RuleField::AgeHours => release
            .published_at
            .map(|published| (now - published).num_minutes() as f64 / 60.0),
        _ => None,
    }
}

fn holds(
    condition: &RuleCondition,
    compiled: Option<&Regex>,
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    now: DateTime<Utc>,
) -> bool {
    let expected = condition.value.trim();
    let values = texts(condition.field, release, traits);
    let contains = |value: &String| {
        let words = super::policy::tokens(value);
        super::policy::contains(&words, expected)
    };
    let threshold = expected.parse::<f64>().ok();
    let actual = number(condition.field, release, traits, now);
    match condition.operator {
        RuleOperator::Contains => values.iter().any(contains),
        RuleOperator::NotContains => !values.iter().any(contains),
        RuleOperator::Is => values
            .iter()
            .any(|value| value.eq_ignore_ascii_case(expected)),
        RuleOperator::IsNot => !values
            .iter()
            .any(|value| value.eq_ignore_ascii_case(expected)),
        RuleOperator::AtLeast => actual.zip(threshold).is_some_and(|(a, b)| a >= b),
        RuleOperator::AtMost => actual.zip(threshold).is_some_and(|(a, b)| a <= b),
        RuleOperator::Matches => {
            compiled.is_some_and(|regex| values.iter().any(|value| regex.is_match(value)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::{
        models::{ReleaseFormat, ReleasePolicy},
        release_name::parse,
    };

    fn release(title: &str, gigabytes: f64, hours_old: i64) -> IndexedRelease {
        IndexedRelease {
            title: title.into(),
            size: (gigabytes * 1_000_000_000.0) as u64,
            published_at: Some(Utc::now() - chrono::Duration::hours(hours_old)),
            categories: vec![2040],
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

    fn assessment(title: &str) -> ReleaseAssessment {
        ReleaseAssessment {
            eligible: true,
            review_required: false,
            score: 100,
            reasons: vec![],
            format: ReleaseFormat::Any,
            traits: parse(title),
            breakdown: vec![],
            coverage: None,
        }
    }

    fn rule(
        field: RuleField,
        operator: RuleOperator,
        value: &str,
        action: RuleAction,
    ) -> DecisionRule {
        DecisionRule {
            name: "Test rule".into(),
            enabled: true,
            conditions: vec![RuleCondition {
                field,
                operator,
                value: value.into(),
            }],
            action,
        }
    }

    fn outcome(
        rule: DecisionRule,
        title: &str,
        gigabytes: f64,
        hours_old: i64,
    ) -> ReleaseAssessment {
        let rules = [rule];
        let mut result = assessment(title);
        CompiledRules::new(&rules).apply(
            &mut result,
            &release(title, gigabytes, hours_old),
            Utc::now(),
        );
        result
    }

    #[test]
    fn rules_score_reject_and_ask_for_review() {
        let title = "Movie.2020.1080p.WEB-DL.DDP5.1.H.265-FLUX";
        let scored = outcome(
            rule(
                RuleField::Group,
                RuleOperator::Is,
                "flux",
                RuleAction::Score { points: 75 },
            ),
            title,
            4.0,
            1,
        );
        assert_eq!(scored.score, 175);
        assert_eq!(scored.breakdown[0].label.as_deref(), Some("Test rule"));
        let rejected = outcome(
            rule(
                RuleField::Codec,
                RuleOperator::Is,
                "hevc",
                RuleAction::Reject,
            ),
            title,
            4.0,
            1,
        );
        assert!(!rejected.eligible);
        assert_eq!(rejected.reasons, vec!["rule_rejected:Test rule"]);
        let reviewed = outcome(
            rule(
                RuleField::SizeGb,
                RuleOperator::AtLeast,
                "3.5",
                RuleAction::Review,
            ),
            title,
            4.0,
            1,
        );
        assert!(reviewed.review_required);
        let untouched = outcome(
            rule(
                RuleField::SizeGb,
                RuleOperator::AtMost,
                "3.5",
                RuleAction::Reject,
            ),
            title,
            4.0,
            1,
        );
        assert!(untouched.eligible);
    }

    #[test]
    fn matching_uses_whole_words_regex_and_age() {
        let title = "Movie.2020.1080p.BluRay.AI.Upscale.x264-GRP";
        assert!(
            !outcome(
                rule(
                    RuleField::Title,
                    RuleOperator::Contains,
                    "ai upscale",
                    RuleAction::Reject
                ),
                title,
                4.0,
                1
            )
            .eligible
        );
        assert!(
            outcome(
                rule(
                    RuleField::Title,
                    RuleOperator::Contains,
                    "upsc",
                    RuleAction::Reject
                ),
                title,
                4.0,
                1
            )
            .eligible
        );
        assert!(
            !outcome(
                rule(
                    RuleField::Title,
                    RuleOperator::Matches,
                    r"up\w+e\.x26[45]",
                    RuleAction::Reject
                ),
                title,
                4.0,
                1
            )
            .eligible
        );
        assert!(
            !outcome(
                rule(
                    RuleField::AgeHours,
                    RuleOperator::AtLeast,
                    "48",
                    RuleAction::Reject
                ),
                title,
                4.0,
                72
            )
            .eligible
        );
    }

    #[test]
    fn disabled_rules_do_nothing_and_missing_values_do_not_match_positively() {
        let mut disabled = rule(
            RuleField::Title,
            RuleOperator::Contains,
            "movie",
            RuleAction::Reject,
        );
        disabled.enabled = false;
        assert!(outcome(disabled, "Movie.2020.1080p.WEB-DL.x264", 4.0, 1).eligible);
        assert!(
            outcome(
                rule(
                    RuleField::Edition,
                    RuleOperator::Is,
                    "Extended",
                    RuleAction::Reject
                ),
                "Movie.2020.1080p.WEB-DL.x264",
                4.0,
                1
            )
            .eligible
        );
        assert!(
            !outcome(
                rule(
                    RuleField::Edition,
                    RuleOperator::IsNot,
                    "Extended",
                    RuleAction::Reject
                ),
                "Movie.2020.1080p.WEB-DL.x264",
                4.0,
                1
            )
            .eligible
        );
    }

    #[test]
    fn validation_rejects_unsafe_or_meaningless_rules() {
        let check = |rule: DecisionRule| {
            ReleasePolicy {
                rules: vec![rule],
                ..Default::default()
            }
            .validate()
            .is_ok()
        };
        assert!(check(rule(
            RuleField::Title,
            RuleOperator::Matches,
            r"\bAI\b",
            RuleAction::Reject
        )));
        assert!(!check(rule(
            RuleField::Title,
            RuleOperator::Matches,
            "(",
            RuleAction::Reject
        )));
        assert!(!check(rule(
            RuleField::Title,
            RuleOperator::AtLeast,
            "3",
            RuleAction::Reject
        )));
        assert!(!check(rule(
            RuleField::SizeGb,
            RuleOperator::AtLeast,
            "lots",
            RuleAction::Reject
        )));
        assert!(!check(rule(
            RuleField::Title,
            RuleOperator::Contains,
            " ",
            RuleAction::Reject
        )));
        assert!(!check(rule(
            RuleField::Title,
            RuleOperator::Contains,
            "x",
            RuleAction::Score { points: 5000 }
        )));
        let mut empty = rule(
            RuleField::Title,
            RuleOperator::Contains,
            "x",
            RuleAction::Reject,
        );
        empty.conditions.clear();
        assert!(!check(empty));
    }
}
