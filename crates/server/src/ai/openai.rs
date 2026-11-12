use super::{Answer, Failure, Query, http_client, status_failure};
use anyhow::anyhow;
use serde_json::{Value, json};

pub(super) const MODEL: &str = "gpt-6.1-terra";
const API: &str = "https://api.openai.com/v1";
const EXCLUDED: [&str; 10] = [
    "-pro",
    "codex",
    "audio",
    "realtime",
    "image",
    "search",
    "transcribe",
    "tts",
    "chat",
    "live",
];

pub(super) async fn models(key: &str) -> Result<Vec<String>, Failure> {
    let response = http_client()?
        .get(format!("{API}/models"))
        .bearer_auth(key)
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    Ok(listed(&crate::integrations::response_json(response).await?))
}

fn dated(id: &str) -> bool {
    let tail = id.rsplit('-').take(3).collect::<Vec<_>>();
    tail.len() == 3
        && tail
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

fn listed(body: &Value) -> Vec<String> {
    let mut models: Vec<String> = body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|model| model["id"].as_str())
        .filter(|id| id.starts_with("gpt-5") || id.starts_with("gpt-6"))
        .filter(|id| !EXCLUDED.iter().any(|part| id.contains(part)) && !dated(id))
        .map(str::to_owned)
        .collect();
    models.sort_by(|left, right| right.cmp(left));
    models.truncate(200);
    models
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
        "store": false,
        "reasoning": {"effort": "low"},
        "max_output_tokens": 12000,
        "text": {"format": {"type": "json_schema", "name": "answer", "strict": true, "schema": query.schema}},
    });
    if query.web_search {
        body["tools"] = json!([{"type": "web_search"}]);
    }
    let response = http_client()?
        .post(format!("{API}/responses"))
        .bearer_auth(key)
        .json(&body)
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    answer(&crate::integrations::response_json(response).await?)
}

pub(super) fn answer(body: &Value) -> Result<Answer, Failure> {
    if body["status"] != "completed" {
        return Err(anyhow!("Response incomplete").into());
    }
    let text: String = body["output"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| item["type"] == "message")
        .flat_map(|item| item["content"].as_array().into_iter().flatten())
        .filter(|part| part["type"] == "output_text")
        .filter_map(|part| part["text"].as_str())
        .collect();
    Ok(Answer {
        value: serde_json::from_str(&text).map_err(|_| anyhow!("Answer is not JSON"))?,
        model: body["model"].as_str().map(str::to_owned),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completed_responses_yield_the_structured_message() {
        let body = json!({"status":"completed","model":"gpt-6.1-terra","output":[
            {"type":"reasoning","summary":[]},
            {"type":"message","content":[{"type":"output_text","text":"{\"verdict\":\"same\"}"}]}
        ]});
        let answer = answer(&body).unwrap();
        assert_eq!(answer.value, json!({"verdict":"same"}));
        assert_eq!(answer.model.as_deref(), Some("gpt-6.1-terra"));
        assert!(answer_is_rejected(
            json!({"status":"incomplete","output":[]})
        ));
        assert!(answer_is_rejected(
            json!({"status":"completed","output":[]})
        ));
    }

    #[test]
    fn listed_models_keep_current_reasoning_models_only() {
        let body = json!({"data":[
            {"id":"gpt-6.1-terra"},{"id":"gpt-6.1-sol"},{"id":"gpt-5.5-pro"},{"id":"gpt-5-2025-08-07"},
            {"id":"gpt-4.1"},{"id":"gpt-realtime-2.1"},{"id":"gpt-live-1"},{"id":"gpt-5.4-mini"}
        ]});
        assert_eq!(
            listed(&body),
            ["gpt-6.1-terra", "gpt-6.1-sol", "gpt-5.4-mini"]
        );
    }

    fn answer_is_rejected(body: Value) -> bool {
        matches!(answer(&body), Err(Failure::Unavailable(_)))
    }
}
