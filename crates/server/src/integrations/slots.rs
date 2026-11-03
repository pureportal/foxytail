use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

pub(super) struct Slot {
    pub nzo_id: String,
    pub status: String,
    pub percentage: Option<f64>,
    pub acquisition_id: Option<Uuid>,
    pub storage: Option<String>,
}

pub(super) fn valid_download_id(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|id| id.hyphenated().to_string() == value)
}

pub(super) fn parse(value: &Value, collection: &str) -> Result<Vec<Slot>> {
    let values = value[collection]["slots"]
        .as_array()
        .context("Missing download slots")?;
    ensure!(values.len() <= 1000, "Too many download slots");
    let mut identifiers = HashSet::new();
    values
        .iter()
        .map(|value| {
            let nzo_id = value["nzo_id"]
                .as_str()
                .context("Missing download identifier")?;
            ensure!(
                valid_download_id(nzo_id) && identifiers.insert(nzo_id),
                "Invalid download identifier"
            );
            let status = value["status"]
                .as_str()
                .context("Missing download status")?;
            ensure!(
                matches!(
                    status,
                    "Idle"
                        | "Completed"
                        | "Checking"
                        | "Downloading"
                        | "Extracting"
                        | "Failed"
                        | "Fetching"
                        | "Grabbing"
                        | "Moving"
                        | "Paused"
                        | "Queued"
                        | "QuickCheck"
                        | "Repairing"
                        | "Running"
                        | "Verifying"
                        | "Deleted"
                        | "Propagating"
                ),
                "Invalid download status"
            );
            let status = if collection == "history"
                && value["loaded"]
                    .as_bool()
                    .context("Invalid post-processing state")?
                && status == "Completed"
            {
                "Moving"
            } else {
                status
            };
            let percentage = match value.get("percentage") {
                Some(value) => {
                    let number: f64 = value
                        .as_str()
                        .context("Invalid download progress")?
                        .parse()?;
                    ensure!(
                        number.is_finite() && (0.0..=100.0).contains(&number),
                        "Invalid download progress"
                    );
                    Some(number)
                }
                None => None,
            };
            let name_field = if collection == "queue" {
                "filename"
            } else {
                "name"
            };
            let acquisition_id = value[name_field]
                .as_str()
                .and_then(|name| name.strip_prefix("foxytail-"))
                .filter(|value| valid_download_id(value))
                .and_then(|value| Uuid::parse_str(value).ok());
            let storage = if collection == "history" && status == "Completed" {
                match value.get("storage") {
                    Some(value) => {
                        let storage = value.as_str().context("Invalid download storage")?;
                        ensure!(
                            storage.len() <= 4096 && !storage.chars().any(char::is_control),
                            "Invalid download storage"
                        );
                        Some(storage.to_owned())
                    }
                    None => None,
                }
            } else {
                None
            };
            Ok(Slot {
                nzo_id: nzo_id.to_owned(),
                status: status.to_owned(),
                percentage,
                acquisition_id,
                storage,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn malformed_download_lists_are_errors() {
        let id = Uuid::new_v4().to_string();
        for value in [
            json!({}),
            json!({"queue":{"slots":null}}),
            json!({"queue":{"slots":[{"nzo_id":id,"status":"Unexpected"}]}}),
            json!({"queue":{"slots":[{"nzo_id":"all","status":"Queued"}]}}),
            json!({"queue":{"slots":[{"nzo_id":id,"status":"Queued","percentage":"NaN"}]}}),
            json!({"queue":{"slots":[{"nzo_id":id,"status":"Queued","percentage":"101"}]}}),
            json!({"queue":{"slots":[{"nzo_id":id,"status":"Queued"},{"nzo_id":id,"status":"Queued"}]}}),
        ] {
            assert!(parse(&value, "queue").is_err());
        }
        assert!(
            parse(&json!({"queue":{"slots":[]}}), "queue")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn correlation_uses_exact_current_names_and_progress() {
        let acquisition = Uuid::new_v4();
        let id = Uuid::new_v4();
        for (collection, field) in [("queue", "filename"), ("history", "name")] {
            let slot = json!({"nzo_id":id,"status":"Downloading","loaded":false,"percentage":"23.5",field:format!("foxytail-{acquisition}"),"password":"secret","storage":"private"});
            let parsed = parse(&json!({collection:{"slots":[slot]}}), collection).unwrap();
            assert_eq!(parsed[0].acquisition_id, Some(acquisition));
            assert_eq!(parsed[0].percentage, Some(23.5));
        }
    }

    #[test]
    fn completion_waits_for_the_history_post_processor_to_release_the_job() {
        let id = Uuid::new_v4();
        for (loaded, expected) in [(true, "Moving"), (false, "Completed")] {
            let response =
                json!({"history":{"slots":[{"nzo_id":id,"status":"Completed","loaded":loaded}]}});
            assert_eq!(parse(&response, "history").unwrap()[0].status, expected);
        }
        assert!(
            parse(
                &json!({"history":{"slots":[{"nzo_id":id,"status":"Completed","loaded":"false"}]}}),
                "history"
            )
            .is_err()
        );
    }
}
