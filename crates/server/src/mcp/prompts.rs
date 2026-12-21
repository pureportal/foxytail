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
    ]
}
