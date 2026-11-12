use super::{Answer, Failure, Query, http_client, json_in_text, status_failure};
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
    query: &Query<'_>,
) -> Result<Answer, Failure> {
    let model = model.unwrap_or(MODEL);
    let mut body = json!({
        "model": model,
        "max_tokens": 16000,
        "system": query.instructions,
        "messages": [{"role": "user", "content": query.input}],
        "output_config": {"effort": "low"},
    });
    if query.web_search {
        body["system"] = json!(format!(
            "{}

Reply with only one JSON object that matches this JSON schema: {}",
            query.instructions, query.schema
        ));
        body["tools"] = json!([{"type": search_tool(model), "name": "web_search", "max_uses": 5}]);
    } else {
        body["output_config"]["format"] = json!({"type": "json_schema", "schema": query.schema});
    }
    if FALLBACK_MODELS.contains(&model) {
        body["fallbacks"] = json!("default");
    }
    let client = http_client()?;
    for _ in 0..4 {
        let mut request = client
            .post(format!("{API}/messages"))
            .header("x-api-key", key)
            .header("anthropic-version", VERSION);
        if FALLBACK_MODELS.contains(&model) {
            request = request.header("anthropic-beta", FALLBACK_BETA);
        }
        let response = request.json(&body).send().await?;
        if !response.status().is_success() {
            return Err(status_failure(response.status()));
        }
        let reply = crate::integrations::response_json(response).await?;
        if reply["stop_reason"] != "pause_turn" {
            return answer(&reply, query.web_search);
        }
        body["messages"]
            .as_array_mut()
            .ok_or_else(|| anyhow!("Conversation missing"))?
            .push(json!({"role": "assistant", "content": reply["content"]}));
    }
    Err(anyhow!("Search did not finish").into())
}

fn search_tool(model: &str) -> &'static str {
    if model.starts_with("claude-opus") || model.starts_with("claude-sonnet") {
        "web_search_20260209"
    } else {
        "web_search_20250305"
    }
}

fn answer(body: &Value, searched: bool) -> Result<Answer, Failure> {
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
    let value = if searched {
        json_in_text(&text).ok_or_else(|| anyhow!("Answer is not JSON"))?
    } else {
        serde_json::from_str(&text).map_err(|_| anyhow!("Answer is not JSON"))?
    };
    Ok(Answer {
        value,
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
        let answer = answer(&body, false).unwrap();
        assert_eq!(answer.value, json!({"verdict":"unsure"}));
        assert_eq!(answer.model.as_deref(), Some("claude-opus-5-5"));
        for stopped in ["refusal", "max_tokens"] {
            let body = json!({"stop_reason":stopped,"content":[{"type":"text","text":"{}"}]});
            assert!(matches!(
                super::answer(&body, false),
                Err(Failure::Unavailable(_))
            ));
        }
    }

    #[test]
    fn searched_messages_read_the_json_after_the_search_results() {
        let body = json!({"model":"claude-sonnet-5-5","stop_reason":"end_turn","content":[
            {"type":"text","text":"I'll look that up."},
            {"type":"server_tool_use","id":"srvtoolu_1","name":"web_search","input":{"query":"Alien 3"}},
            {"type":"web_search_tool_result","tool_use_id":"srvtoolu_1","content":[]},
            {"type":"text","text":"{\"names\":[\"Alien³\"],\"sources\":[]}"}
        ]});
        let answer = answer(&body, true).unwrap();
        assert_eq!(answer.value, json!({"names":["Alien³"],"sources":[]}));
        assert_eq!(search_tool("claude-haiku-5-5"), "web_search_20250305");
        assert_eq!(search_tool("claude-opus-5-5"), "web_search_20260209");
    }
}
