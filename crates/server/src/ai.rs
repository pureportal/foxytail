pub mod api;
mod complete;
pub(crate) mod history;
mod settings;
pub mod sign_in;

pub(crate) use api::ready;
pub(crate) use complete::{Outcome, autopilot_active, autopilot_enabled, complete};
pub(crate) use history::{RunResult, Subject, Task};
pub(crate) use settings::service;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub(crate) struct Prompt<'a> {
    pub instructions: &'a str,
    pub input: String,
    pub schema: Value,
    pub web_search: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WebSource {
    pub title: String,
    pub url: String,
}

const SEARCH_INSTRUCTIONS: &str = " You can search the web. Search whenever it helps you answer correctly and list the pages you relied on in sources; leave sources empty when you did not search.";
const SOURCE_LIMIT: usize = 6;

fn searching_schema(schema: &Value) -> Value {
    let mut schema = schema.clone();
    schema["properties"]["sources"] = json!({
        "type": "array",
        "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["title", "url"],
            "properties": {"title": {"type": "string"}, "url": {"type": "string"}},
        },
    });
    if let Some(required) = schema["required"].as_array_mut() {
        required.push(json!("sources"));
    }
    schema
}

fn strip_citations(value: &mut Value, found: &mut Vec<Value>) {
    static LINK: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(\s*\()?\[([^\]\n]{1,200})\]\((https?://[^)\s]{1,2000})\)(\))?")
            .unwrap()
    });
    match value {
        Value::String(text) if text.contains("](http") => {
            let cleaned = LINK.replace_all(text, |captures: &regex::Captures<'_>| {
                let url = captures[3]
                    .replace("?utm_source=openai", "")
                    .replace("&utm_source=openai", "");
                found.push(json!({"title": captures[2].trim(), "url": url}));
                let opening = captures.get(1).map_or("", |found| found.as_str());
                let closing = captures.get(4).map_or("", |found| found.as_str());
                if opening.is_empty() || closing.is_empty() {
                    format!("{opening}{}{closing}", &captures[2])
                } else {
                    String::new()
                }
            });
            *text = cleaned.trim().to_owned();
        }
        Value::Array(items) => items
            .iter_mut()
            .for_each(|item| strip_citations(item, found)),
        Value::Object(fields) => fields
            .iter_mut()
            .filter(|(key, _)| *key != "sources")
            .for_each(|(_, field)| strip_citations(field, found)),
        _ => {}
    }
}

fn take_sources(value: &mut Value) -> Vec<WebSource> {
    let mut cited = Vec::new();
    strip_citations(value, &mut cited);
    let mut listed = value
        .as_object_mut()
        .and_then(|object| object.remove("sources"))
        .unwrap_or_default();
    if let Some(entries) = listed.as_array_mut() {
        entries.extend(cited);
    } else {
        listed = Value::Array(cited);
    }
    let mut sources: Vec<WebSource> = Vec::new();
    for entry in listed.as_array().into_iter().flatten() {
        let Some(url) = entry["url"]
            .as_str()
            .and_then(|url| url::Url::parse(url.trim()).ok())
            .filter(|url| {
                matches!(url.scheme(), "https" | "http")
                    && url.host_str().is_some()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.as_str().len() <= 2000
            })
        else {
            continue;
        };
        let title: String = entry["title"]
            .as_str()
            .map(str::trim)
            .filter(|title| !title.is_empty())
            .unwrap_or_else(|| url.host_str().unwrap_or_default())
            .chars()
            .filter(|character| !character.is_control())
            .take(200)
            .collect();
        if sources.iter().all(|source| source.url != url.as_str()) {
            sources.push(WebSource {
                title,
                url: url.into(),
            });
        }
        if sources.len() == SOURCE_LIMIT {
            break;
        }
    }
    sources
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn searching_answers_add_a_required_source_list() {
        let schema = json!({"type":"object","additionalProperties":false,"required":["answer"],"properties":{"answer":{"type":"string"}}});
        let searching = searching_schema(&schema);
        assert_eq!(searching["required"], json!(["answer", "sources"]));
        assert_eq!(
            searching["properties"]["sources"]["items"]["required"],
            json!(["title", "url"])
        );
    }

    #[test]
    fn inline_citations_move_into_the_source_list() {
        let mut value = json!({
            "meaning": "A feast on September 29. ([elizabethan.org](https://elizabethan.org/compendium/30.html?utm_source=openai))",
            "context": "See [the guide](https://example.org/guide) for more.",
            "alternatives": ["plain"],
            "sources": [{"title": "Guide", "url": "https://example.org/guide"}]
        });
        let sources = take_sources(&mut value);
        assert_eq!(value["meaning"], "A feast on September 29.");
        assert_eq!(value["context"], "See the guide for more.");
        assert_eq!(value["alternatives"], json!(["plain"]));
        assert_eq!(
            sources,
            [
                WebSource {
                    title: "Guide".into(),
                    url: "https://example.org/guide".into()
                },
                WebSource {
                    title: "elizabethan.org".into(),
                    url: "https://elizabethan.org/compendium/30.html".into()
                },
            ]
        );
    }

    #[test]
    fn sources_keep_unique_web_pages_only() {
        let mut value = json!({"answer":"x","sources":[
            {"title":" Wikipedia ","url":"https://en.wikipedia.org/wiki/Alien_3"},
            {"title":"Again","url":"https://en.wikipedia.org/wiki/Alien_3"},
            {"title":"Local","url":"file:///etc/passwd"},
            {"title":"","url":"https://www.imdb.com/title/tt0103644/"},
            {"title":"Secret","url":"https://user:pass@example.com/"}
        ]});
        let sources = take_sources(&mut value);
        assert_eq!(value, json!({"answer":"x"}));
        assert_eq!(
            sources,
            [
                WebSource {
                    title: "Wikipedia".into(),
                    url: "https://en.wikipedia.org/wiki/Alien_3".into()
                },
                WebSource {
                    title: "www.imdb.com".into(),
                    url: "https://www.imdb.com/title/tt0103644/".into()
                },
            ]
        );
    }
}
