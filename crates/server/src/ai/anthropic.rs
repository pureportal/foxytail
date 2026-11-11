use super::{Answer, Failure, Prompt, http_client, status_failure};
use anyhow::anyhow;
use serde_json::{Value, json};

pub(super) const MODEL: &str = "claude-opus-5-5";
const API: &str = "https://api.anthropic.com/v1";
const VERSION: &str = "2026-10-21";
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const FALLBACK_MODELS: [&str; 4] = [
    "claude-fable-5-1",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
];
const FAMILIES: [&str; 8] = [
    "claude-fable-5",
    "claude-opus-5",
    "claude-opus-4-8",
    "claude-opus-4-7",
    "claude-opus-4-6",
    "claude-sonnet-5",
    "claude-sonnet-4-6",
    "claude-haiku-5",
];

pub(super) async fn models(key: &str) -> Result<Vec<String>, Failure> {
    let client = http_client()?;
    let mut models = Vec::new();
    let mut after: Option<String> = None;
    for _ in 0..5 {
        let mut request = client
            .get(format!("{API}/models"))
            .header("x-api-key", key)
            .header("anthropic-version", VERSION)
            .query(&[("limit", "100")]);
        if let Some(after) = &after {
            request = request.query(&[("after_id", after.as_str())]);
        }
        let response = request.send().await?;
        if !response.status().is_success() {
            return Err(status_failure(response.status()));
        }
        let page = crate::integrations::response_json(response).await?;
        models.extend(listed(&page));
        after = page["last_id"]
            .as_str()
            .filter(|_| page["has_more"] == true)
            .map(str::to_owned);
        if after.is_none() {
            break;
        }
    }
    models.truncate(200);
    Ok(models)
}

fn listed(page: &Value) -> Vec<String> {
    page["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|model| model["id"].as_str())
        .filter(|id| FAMILIES.iter().any(|family| id.starts_with(family)))
        .map(str::to_owned)
        .collect()
}

pub(super) async fn complete(
    key: &str,
    model: Option<&str>,
    prompt: &Prompt<'_>,
) -> Result<Answer, Failure> {
    let model = model.unwrap_or(MODEL);
    let mut body = json!({
        "model": model,
        "max_tokens": 16000,
        "system": prompt.instructions,
        "messages": [{"role": "user", "content": prompt.input}],
        "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": prompt.schema}},
    });
    let mut request = http_client()?
        .post(format!("{API}/messages"))
        .header("x-api-key", key)
        .header("anthropic-version", VERSION);
    if FALLBACK_MODELS.contains(&model) {
        body["fallbacks"] = json!("default");
        request = request.header("anthropic-beta", FALLBACK_BETA);
    }
    let response = request.json(&body).send().await?;
    if !response.status().is_success() {
        return Err(status_failure(response.status()));
    }
    answer(&crate::integrations::response_json(response).await?)
}

fn answer(body: &Value) -> Result<Answer, Failure> {
    if body["stop_reason"] != "end_turn" {
        return Err(anyhow!("Message stopped early").into());
    }
    let text: String = body["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|block| block["type"] == "text")
        .filter_map(|block| block["text"].as_str())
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
    fn listed_models_keep_families_with_effort_and_structured_output() {
        let page = json!({"data":[
            {"id":"claude-opus-5-5"},{"id":"claude-sonnet-5-5"},{"id":"claude-haiku-5-5"},
            {"id":"claude-haiku-4-5"},{"id":"claude-mythos-5-1"},{"id":"claude-3-7-sonnet"}
        ]});
        assert_eq!(
            listed(&page),
            ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]
        );
    }

    #[test]
    fn finished_messages_yield_the_structured_text() {
        let body = json!({"model":"claude-opus-5-5","stop_reason":"end_turn","content":[
            {"type":"thinking","thinking":""},
            {"type":"text","text":"{\"verdict\":\"unsure\"}"}
        ]});
        let answer = answer(&body).unwrap();
        assert_eq!(answer.value, json!({"verdict":"unsure"}));
        assert_eq!(answer.model.as_deref(), Some("claude-opus-5-5"));
        for stopped in ["refusal", "max_tokens"] {
            let body = json!({"stop_reason":stopped,"content":[{"type":"text","text":"{}"}]});
            assert!(matches!(super::answer(&body), Err(Failure::Unavailable(_))));
        }
    }
}
