use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::indexer::{
        judge,
        models::{IndexedRelease, ReleaseAssessment, ReleasePolicy},
        rules::CompiledRules,
    },
    metadata::providers::Patch,
    requests::{coverage, scope::RequestScope},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

const MOST_RELEASES: usize = 200;
const TEST_CATEGORY: u32 = 1;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionTestRelease {
    pub title: String,
    #[serde(default)]
    pub size_gb: Option<f64>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionTestInput {
    pub policy: ReleasePolicy,
    pub kind: String,
    #[serde(default)]
    pub releases: Vec<DecisionTestRelease>,
    #[serde(default)]
    pub request_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DecisionTestItem {
    pub title: String,
    pub size: u64,
    pub assessment: ReleaseAssessment,
    pub current_score: Option<i32>,
    pub current_eligible: Option<bool>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DecisionTestResult {
    pub items: Vec<DecisionTestItem>,
}

fn pasted(release: &DecisionTestRelease, policy: &ReleasePolicy) -> Result<IndexedRelease, ()> {
    let title = release.title.trim();
    if title.is_empty() || title.len() > 500 || title.chars().any(char::is_control) {
        return Err(());
    }
    let size = match release.size_gb {
        Some(size) if size.is_finite() && size > 0.0 => (size * 1_000_000_000.0) as u64,
        Some(_) => return Err(()),
        None => policy.min_size.unwrap_or(1),
    };
    Ok(IndexedRelease {
        title: title.to_owned(),
        size,
        published_at: None,
        categories: vec![TEST_CATEGORY],
        passworded: false,
        inner_archive: false,
        language: None,
        release_group: None,
        imdb_id: None,
        tmdb_id: None,
        season: None,
        episode: None,
        subtitles: None,
    })
}

fn ranked(mut items: Vec<DecisionTestItem>) -> DecisionTestResult {
    items.sort_by(|a, b| {
        b.assessment
            .eligible
            .cmp(&a.assessment.eligible)
            .then(b.assessment.score.cmp(&a.assessment.score))
            .then(a.title.cmp(&b.title))
    });
    DecisionTestResult { items }
}

fn invalid() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_decision_test")
}

fn test_pasted(input: &DecisionTestInput) -> ApiResult<DecisionTestResult> {
    if input.releases.is_empty() || input.releases.len() > MOST_RELEASES {
        return Err(invalid());
    }
    let rules = CompiledRules::new(&input.policy.rules);
    let subject = judge::Subject {
        policy: &input.policy,
        rules: &rules,
        categories: &[TEST_CATEGORY],
        kind: &input.kind,
        source: None,
        scope: &RequestScope::Title,
        episodes: &[],
        languages: &[],
        now: Utc::now(),
    };
    let mut items = Vec::with_capacity(input.releases.len());
    for release in &input.releases {
        let mut indexed = pasted(release, &input.policy).map_err(|_| invalid())?;
        let mut assessment = judge::evaluate(&mut indexed, &subject);
        assessment
            .reasons
            .retain(|reason| reason != "identity_requires_review");
        assessment.review_required = false;
        items.push(DecisionTestItem {
            title: indexed.title,
            size: indexed.size,
            assessment,
            current_score: None,
            current_eligible: None,
        });
    }
    Ok(ranked(items))
}

async fn test_saved(
    state: &AppState,
    input: &DecisionTestInput,
    request: Uuid,
) -> ApiResult<DecisionTestResult> {
    let mut connection = state.db.acquire().await?;
    let (kind, scope, source): (String, Value, Value) = sqlx::query_as("SELECT kind,scope,coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1 AND NOT protected")
        .bind(request)
        .fetch_optional(&mut *connection)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let internal = || {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_release_candidate",
        )
    };
    let scope: RequestScope = serde_json::from_value(scope).map_err(|_| internal())?;
    let source: Option<Patch> = serde_json::from_value(source).map_err(|_| internal())?;
    let episodes = if matches!(kind.as_str(), "series" | "anime") {
        coverage::episode_states(&mut connection, request).await?
    } else {
        Vec::new()
    };
    let saved: Vec<(Value, Value)> = sqlx::query_as("SELECT c.release,c.assessment FROM release_candidates c WHERE c.search_id=(SELECT s.id FROM release_searches s WHERE s.request_id=$1 ORDER BY s.created_at DESC LIMIT 1) ORDER BY (c.assessment->>'score')::integer DESC,c.id LIMIT $2")
        .bind(request)
        .bind(MOST_RELEASES as i64)
        .fetch_all(&mut *connection)
        .await?;
    let rules = CompiledRules::new(&input.policy.rules);
    let now = Utc::now();
    let mut items = Vec::with_capacity(saved.len());
    for (release, current) in saved {
        let mut release: IndexedRelease =
            serde_json::from_value(release).map_err(|_| internal())?;
        let current: ReleaseAssessment = serde_json::from_value(current).map_err(|_| internal())?;
        let categories = release.categories.clone();
        let assessment = judge::evaluate(
            &mut release,
            &judge::Subject {
                policy: &input.policy,
                rules: &rules,
                categories: &categories,
                kind: &kind,
                source: source.as_ref(),
                scope: &scope,
                episodes: &episodes,
                languages: &[],
                now,
            },
        );
        items.push(DecisionTestItem {
            title: release.title,
            size: release.size,
            assessment,
            current_score: Some(current.score),
            current_eligible: Some(current.eligible),
        });
    }
    Ok(ranked(items))
}

#[utoipa::path(post, path = "/api/v1/decision-profiles/test", operation_id = "decision_profile_test", tag = "acquisition", request_body = DecisionTestInput, responses((status = 200, body = DecisionTestResult), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn test(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DecisionTestInput>,
) -> ApiResult<Json<DecisionTestResult>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    if !matches!(input.kind.as_str(), "movie" | "series" | "anime")
        || input.policy.validate().is_err()
    {
        return Err(invalid());
    }
    let result = match input.request_id {
        Some(request) => test_saved(&state, &input, request).await?,
        None => test_pasted(&input)?,
    };
    Ok(Json(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::{
        models::{PackPreference, Preference},
        rules::{DecisionRule, RuleAction, RuleCondition, RuleField, RuleOperator},
    };

    fn input(policy: ReleasePolicy, titles: &[&str]) -> DecisionTestInput {
        DecisionTestInput {
            policy,
            kind: "series".into(),
            releases: titles
                .iter()
                .map(|title| DecisionTestRelease {
                    title: (*title).to_owned(),
                    size_gb: None,
                })
                .collect(),
            request_id: None,
        }
    }

    #[test]
    fn pasted_titles_rank_by_the_policy_without_identity_noise() {
        let mut policy = ReleasePolicy {
            target_resolution: Some(1080),
            packs: PackPreference::Prefer,
            ..Default::default()
        };
        policy
            .preferences
            .codec
            .insert("avc".into(), Preference::Block);
        policy.rules.push(DecisionRule {
            name: "Favourite team".into(),
            enabled: true,
            conditions: vec![RuleCondition {
                field: RuleField::Group,
                operator: RuleOperator::Is,
                value: "HONE".into(),
            }],
            action: RuleAction::Score { points: 500 },
        });
        let result = test_pasted(&input(
            policy,
            &[
                "Show.S01E01.1080p.WEB-DL.H.264-GRP",
                "Show.S01E01.1080p.WEB-DL.H.265-GRP",
                "Show.S01.1080p.WEB-DL.H.265-HONE",
            ],
        ))
        .unwrap();
        assert_eq!(result.items[0].title, "Show.S01.1080p.WEB-DL.H.265-HONE");
        assert!(result.items[0].assessment.eligible);
        assert!(!result.items[0].assessment.review_required);
        assert!(
            !result.items[0]
                .assessment
                .reasons
                .contains(&"identity_requires_review".to_owned())
        );
        assert_eq!(result.items[2].title, "Show.S01E01.1080p.WEB-DL.H.264-GRP");
        assert!(!result.items[2].assessment.eligible);
    }

    #[test]
    fn rejects_empty_oversized_and_malformed_input() {
        assert!(test_pasted(&input(ReleasePolicy::default(), &[])).is_err());
        assert!(test_pasted(&input(ReleasePolicy::default(), &["  "])).is_err());
        let many = vec!["Show.S01E01"; MOST_RELEASES + 1];
        assert!(test_pasted(&input(ReleasePolicy::default(), &many)).is_err());
        let mut negative = input(ReleasePolicy::default(), &["Show.S01E01"]);
        negative.releases[0].size_gb = Some(-1.0);
        assert!(test_pasted(&negative).is_err());
    }
}
