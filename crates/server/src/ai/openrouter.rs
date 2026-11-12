use super::{Answer, Failure, Query, http_client, openai, status_failure};
use anyhow::anyhow;
use base64::Engine;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub(super) const MODEL: &str = "openai/gpt-6.1-terra";
const API: &str = "https://openrouter.ai/api/v1";
const VENDORS: [&str; 3] = ["openai/", "anthropic/", "google/"];

pub(super) struct Authorization {
    pub url: String,
    pub verifier: String,
}

pub(super) fn authorize(callback: &url::Url, state: &str) -> Authorization {
    let verifier =
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(Sha256::digest(verifier.as_bytes()));
    let mut url = url::Url::parse("https://openrouter.ai/auth").unwrap();
    url.query_pairs_mut()
        .append_pair("callback_url", callback.as_str())
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("key_label", "Foxytail")
        .append_pair("state", state);
    Authorization {
        url: url.into(),
        verifier,
    }
}

pub(super) async fn exchange(code: &str, verifier: &str) -> Result<String, Failure> {
    let response = http_client()?
        .post(format!("{API}/auth/keys"))
        .json(&json!({"code": code, "code_verifier": verifier, "code_challenge_method": "S256"}))
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    let body = crate::integrations::response_json(response).await?;
    body["key"]
        .as_str()
        .filter(|key| (16..=512).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic()))
        .map(str::to_owned)
        .ok_or_else(|| anyhow!("Key missing").into())
}

pub(super) async fn verify(key: &str) -> Result<(), Failure> {
    let response = http_client()?
        .get(format!("{API}/key"))
        .bearer_auth(key)
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    Ok(())
}

pub(super) async fn models() -> Result<Vec<String>, Failure> {
    let response = http_client()?.get(format!("{API}/models")).send().await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    Ok(listed(&crate::integrations::response_json(response).await?))
}

fn listed(body: &Value) -> Vec<String> {
    let mut models: Vec<(i64, String)> = body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|model| {
            model["supported_parameters"]
                .as_array()
                .is_some_and(|parameters| parameters.iter().any(|p| p == "structured_outputs"))
                && model["architecture"]["output_modalities"] == json!(["text"])
        })
        .filter_map(|model| Some((model["created"].as_i64()?, model["id"].as_str()?)))
        .filter(|(_, id)| {
            VENDORS.iter().any(|vendor| id.starts_with(vendor))
                && !id.contains(':')
                && !id.ends_with("-pro")
        })
        .map(|(created, id)| (created, id.to_owned()))
        .collect();
    models.sort_by(|left, right| right.cmp(left));
    models.truncate(60);
    models.into_iter().map(|(_, id)| id).collect()
}

pub(super) async fn complete(
    key: &str,
    model: Option<&str>,
    query: &Query<'_>,
) -> Result<Answer, Failure> {
    let mut body = json!({
        "model": model.unwrap_or(MODEL),
        "instructions": query.instructions,
        "input": query.input,
        "reasoning": {"effort": "low"},
        "max_output_tokens": 12000,
        "text": {"format": {"type": "json_schema", "name": "answer", "strict": true, "schema": query.schema}},
    });
    if query.web_search {
        body["tools"] = json!([{"type": "openrouter:web_search", "parameters": {"max_results": 5, "max_uses": 4}}]);
    }
    let response = http_client()?
        .post(format!("{API}/responses"))
        .bearer_auth(key)
        .header("X-Title", "Foxytail")
        .json(&body)
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    openai::answer(&crate::integrations::response_json(response).await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_in_links_send_a_matching_challenge_back_to_foxytail() {
        let callback = url::Url::parse("https://media.example/api/v1/ai/callback").unwrap();
        let authorization = authorize(&callback, "state-1");
        let url = url::Url::parse(&authorization.url).unwrap();
        let query: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(url.host_str(), Some("openrouter.ai"));
        assert_eq!(query["callback_url"], callback.as_str());
        assert_eq!(query["state"], "state-1");
        assert_eq!(query["code_challenge_method"], "S256");
        assert_eq!(
            query["code_challenge"],
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .encode(Sha256::digest(authorization.verifier.as_bytes()))
        );
        assert_ne!(
            authorize(&callback, "state-1").verifier,
            authorization.verifier
        );
    }

    #[test]
    fn listed_models_keep_current_text_models_with_structured_output() {
        let body = json!({"data":[
            {"id":"openai/gpt-6.1-terra","created":3,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["text"]}},
            {"id":"anthropic/claude-sonnet-5.5","created":2,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["text"]}},
            {"id":"openai/gpt-6.1-terra:batch","created":3,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["text"]}},
            {"id":"openai/gpt-6.1-sol-pro","created":4,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["text"]}},
            {"id":"google/gemini-nano-banana-2.1","created":5,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["image","text"]}},
            {"id":"meta/llama-5","created":6,"supported_parameters":["structured_outputs"],"architecture":{"output_modalities":["text"]}},
            {"id":"google/gemini-4-argon","created":1,"supported_parameters":["tools"],"architecture":{"output_modalities":["text"]}}
        ]});
        assert_eq!(
            listed(&body),
            ["openai/gpt-6.1-terra", "anthropic/claude-sonnet-5.5"]
        );
    }
}
