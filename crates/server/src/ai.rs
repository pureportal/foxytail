mod anthropic;
pub mod api;
mod cli;
mod connections;
mod install;
mod openai;
mod provider;
pub mod sign_in;

pub(crate) use connections::{Outcome, autopilot_active, complete};
pub use provider::{Access, Provider};

use serde_json::Value;

pub(crate) struct Prompt<'a> {
    pub instructions: &'a str,
    pub input: String,
    pub schema: Value,
}

pub(crate) struct Answer {
    pub value: Value,
    pub model: Option<String>,
}

#[derive(Debug)]
pub(crate) enum Failure {
    SignedOut,
    Limited,
    Unavailable(anyhow::Error),
}

impl From<anyhow::Error> for Failure {
    fn from(error: anyhow::Error) -> Self {
        Self::Unavailable(error)
    }
}

impl From<reqwest::Error> for Failure {
    fn from(error: reqwest::Error) -> Self {
        Self::Unavailable(error.into())
    }
}

fn status_failure(status: reqwest::StatusCode) -> Failure {
    match status.as_u16() {
        401 | 403 => Failure::SignedOut,
        402 | 429 => Failure::Limited,
        code => Failure::Unavailable(anyhow::anyhow!("Provider returned status {code}")),
    }
}

fn http_client() -> Result<reqwest::Client, Failure> {
    Ok(reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Foxytail")
        .build()?)
}

fn json_in_text(text: &str) -> Option<Value> {
    let trimmed = text.trim();
    if let Ok(value) = serde_json::from_str::<Value>(trimmed)
        && value.is_object()
    {
        return Some(value);
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    serde_json::from_str::<Value>(trimmed.get(start..=end)?)
        .ok()
        .filter(Value::is_object)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn answers_are_read_from_plain_and_fenced_text() {
        assert_eq!(
            json_in_text("{\"verdict\":\"same\"}"),
            Some(json!({"verdict":"same"}))
        );
        assert_eq!(
            json_in_text("```json\n{\"verdict\":\"different\"}\n```"),
            Some(json!({"verdict":"different"}))
        );
        assert_eq!(json_in_text("no answer"), None);
        assert_eq!(json_in_text("[1,2]"), None);
    }

    #[test]
    fn provider_statuses_map_to_connection_states() {
        assert!(matches!(
            status_failure(reqwest::StatusCode::UNAUTHORIZED),
            Failure::SignedOut
        ));
        assert!(matches!(
            status_failure(reqwest::StatusCode::TOO_MANY_REQUESTS),
            Failure::Limited
        ));
        assert!(matches!(
            status_failure(reqwest::StatusCode::BAD_GATEWAY),
            Failure::Unavailable(_)
        ));
    }
}
