use pureportal_api::{
    actor::Actor,
    mcp::{PromptArgument, PromptDefinition},
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};

fn user_message(text: String) -> Vec<Value> {
    vec![json!({ "role": "user", "content": { "type": "text", "text": text } })]
}

pub(super) fn all() -> Vec<PromptDefinition> {
    vec![
        PromptDefinition {
            name: "whats_new".to_owned(),
            title: "What's new".to_owned(),
            description: "Summarizes the titles added to the library and the requests that finished recently.".to_owned(),
            arguments: vec![PromptArgument {
                name: "days".to_owned(),
                description: "How many days to look back".to_owned(),
                required: false,
                complete: None,
            }],
            messages: Arc::new(|arguments: BTreeMap<String, String>, _actor: Actor| {
                Box::pin(async move {
                    let days = arguments
                        .get("days")
                        .and_then(|days| days.parse::<u16>().ok())
                        .unwrap_or(7);
                    user_message(format!(
                        "In Foxytail, list the titles added in the last {days} days with search_library sorted by date added, and the requests that finished in that time with list_requests. Group them by movies, series, music and books."
                    ))
                })
            }),
        },
        PromptDefinition {
            name: "movie_night".to_owned(),
            title: "Movie night".to_owned(),
            description: "Suggests three movies from the library for tonight and offers to play one.".to_owned(),
            arguments: vec![PromptArgument {
                name: "mood".to_owned(),
                description: "What the evening should feel like".to_owned(),
                required: false,
                complete: None,
            }],
            messages: Arc::new(|arguments: BTreeMap<String, String>, _actor: Actor| {
                Box::pin(async move {
                    let mood = arguments
                        .get("mood")
                        .map(|mood| format!(" that fit this mood: {mood}"))
                        .unwrap_or_default();
                    user_message(format!(
                        "In Foxytail, suggest three movies from my library{mood} that I have not finished, using search_library and list_continue_watching. Then offer to play one with list_playback_devices and control_playback."
                    ))
                })
            }),
        },
        PromptDefinition {
            name: "add_to_library".to_owned(),
            title: "Add to the library".to_owned(),
            description: "Checks whether the library has a title and requests it when it does not.".to_owned(),
            arguments: vec![PromptArgument {
                name: "title".to_owned(),
                description: "Movie, series, album or book".to_owned(),
                required: true,
                complete: None,
            }],
            messages: Arc::new(|arguments: BTreeMap<String, String>, _actor: Actor| {
                Box::pin(async move {
                    let title = arguments.get("title").map(String::as_str).unwrap_or_default();
                    user_message(format!(
                        "In Foxytail, check with search_library whether my library already has \"{title}\". If it does not, look it up with find_titles and show me the best matches with their year. After I pick one, request it with request_title and tell me the request's status from get_request."
                    ))
                })
            }),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use pureportal_api::actor::ActorVia;
    use std::collections::BTreeSet;

    fn tool_names() -> BTreeSet<String> {
        let document: Value =
            serde_json::from_str(include_str!("../../../../openapi/foxytail.openapi.json"))
                .unwrap();
        let snapshot: Value =
            serde_json::from_str(include_str!("../../../../openapi/foxytail.tools.json")).unwrap();
        document["paths"]
            .as_object()
            .unwrap()
            .values()
            .flat_map(|methods| methods.as_object().unwrap().values())
            .filter_map(|operation| operation["operationId"].as_str())
            .chain(
                snapshot["tools"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(|tool| tool["name"].as_str()),
            )
            .map(str::to_owned)
            .collect()
    }

    #[tokio::test]
    async fn prompts_name_only_tools_foxytail_offers() {
        let known = tool_names();
        let prompts = all();
        assert!(
            (3..=6).contains(&prompts.len()),
            "{} prompts",
            prompts.len()
        );
        for prompt in prompts {
            let arguments = prompt
                .arguments
                .iter()
                .map(|argument| (argument.name.clone(), "Example".to_owned()))
                .collect();
            let actor = Actor {
                user_id: "user".to_owned(),
                tenant_id: None,
                scopes: Vec::new(),
                via: ActorVia::Mcp,
                grant_id: None,
                client_id: None,
            };
            let messages = (prompt.messages)(arguments, actor).await;
            let text = messages
                .iter()
                .filter_map(|message| message["content"]["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            let unknown: Vec<&str> = text
                .split(|character: char| !(character.is_ascii_lowercase() || character == '_'))
                .filter(|word| word.contains('_') && !known.contains(*word))
                .collect();
            assert!(unknown.is_empty(), "{}: {unknown:?}", prompt.name);
        }
    }
}
