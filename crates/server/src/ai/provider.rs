use super::{Answer, Failure, Query, anthropic, cli, openai, openrouter};
use crate::AppState;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    Codex,
    Openai,
    ClaudeCode,
    Anthropic,
    Copilot,
    Openrouter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    ApiKey,
    SignIn,
    Redirect,
}

impl Provider {
    pub const ALL: [Self; 6] = [
        Self::Codex,
        Self::Openai,
        Self::ClaudeCode,
        Self::Anthropic,
        Self::Copilot,
        Self::Openrouter,
    ];

    pub(crate) fn key(self) -> &'static str {
        match self {
            Self::Openai => "openai",
            Self::Codex => "codex",
            Self::Anthropic => "anthropic",
            Self::ClaudeCode => "claude_code",
            Self::Copilot => "copilot",
            Self::Openrouter => "openrouter",
        }
    }

    pub(crate) fn from_key(value: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|provider| provider.key() == value)
    }

    pub fn vendor(self) -> &'static str {
        match self {
            Self::Codex | Self::Openai => "OpenAI",
            Self::ClaudeCode | Self::Anthropic => "Anthropic",
            Self::Copilot => "GitHub",
            Self::Openrouter => "OpenRouter",
        }
    }

    pub fn account(self) -> &'static str {
        match self {
            Self::Openai | Self::Anthropic => "API key",
            Self::Codex => "ChatGPT account",
            Self::ClaudeCode => "Claude account",
            Self::Copilot => "GitHub account",
            Self::Openrouter => "OpenRouter account",
        }
    }

    pub fn key_page(self) -> Option<&'static str> {
        match self {
            Self::Openai => Some("https://platform.openai.com/api-keys"),
            Self::Anthropic => Some("https://platform.claude.com/settings/keys"),
            Self::Codex | Self::ClaudeCode | Self::Copilot | Self::Openrouter => None,
        }
    }

    pub fn access(self) -> Access {
        match (self, self.cli()) {
            (Self::Openrouter, _) => Access::Redirect,
            (_, Some(_)) => Access::SignIn,
            (_, None) => Access::ApiKey,
        }
    }

    pub fn searches_web(self) -> bool {
        self != Self::Copilot
    }

    pub(super) fn cli(self) -> Option<pureportal_ai::Provider> {
        match self {
            Self::Openai | Self::Anthropic | Self::Openrouter => None,
            Self::Codex => Some(pureportal_ai::Provider::Codex),
            Self::ClaudeCode => Some(pureportal_ai::Provider::Claude),
            Self::Copilot => Some(pureportal_ai::Provider::Copilot),
        }
    }

    pub fn available(self) -> bool {
        self.cli().is_none() || matches!(pureportal_ai::enabled(), Ok(true))
    }

    pub fn recommended_model(self, models: &[String]) -> Option<String> {
        match self {
            Self::Openai => Some(openai::MODEL.into()),
            Self::Anthropic => Some(anthropic::MODEL.into()),
            Self::Openrouter => Some(openrouter::MODEL.into()),
            Self::ClaudeCode => Some("sonnet".into()),
            Self::Codex => models.first().cloned(),
            Self::Copilot => None,
        }
    }

    pub(super) async fn models(self, key: &str) -> Result<Vec<String>, Failure> {
        match self {
            Self::Openai => openai::models(key).await,
            Self::Anthropic => anthropic::models(key).await,
            Self::Openrouter => openrouter::models().await,
            Self::Codex | Self::ClaudeCode | Self::Copilot => Ok(Vec::new()),
        }
    }

    pub(super) async fn complete(
        self,
        state: &AppState,
        key: Option<&str>,
        model: Option<&str>,
        query: &Query<'_>,
    ) -> Result<Answer, Failure> {
        match (self, self.cli(), key) {
            (Self::Openai, _, Some(key)) => openai::complete(key, model, query).await,
            (Self::Anthropic, _, Some(key)) => anthropic::complete(key, model, query).await,
            (Self::Openrouter, _, Some(key)) => openrouter::complete(key, model, query).await,
            (_, Some(tool), None) => cli::complete(state, tool, model, query).await,
            _ => Err(Failure::SignedOut),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_keys_round_trip_and_match_serialization() {
        for provider in Provider::ALL {
            assert_eq!(Provider::from_key(provider.key()), Some(provider));
            assert_eq!(
                serde_json::to_value(provider).unwrap(),
                serde_json::json!(provider.key())
            );
        }
        assert_eq!(Provider::from_key("unknown"), None);
    }

    #[test]
    fn command_line_providers_sign_in_and_api_providers_use_keys() {
        assert_eq!(Provider::Openai.access(), Access::ApiKey);
        assert_eq!(Provider::Anthropic.access(), Access::ApiKey);
        assert_eq!(Provider::Openrouter.access(), Access::Redirect);
        assert!(!Provider::Copilot.searches_web());
        assert!(Provider::Codex.searches_web());
        assert!(Provider::ClaudeCode.searches_web());
        for provider in [Provider::Codex, Provider::ClaudeCode, Provider::Copilot] {
            assert_eq!(provider.access(), Access::SignIn);
        }
    }

    #[test]
    fn every_vendor_lists_browser_sign_in_before_its_api_key() {
        for vendor in ["OpenAI", "Anthropic"] {
            let methods: Vec<_> = Provider::ALL
                .into_iter()
                .filter(|provider| provider.vendor() == vendor)
                .map(Provider::access)
                .collect();
            assert_eq!(methods, [Access::SignIn, Access::ApiKey]);
        }
    }
}
