use super::models::ExtraType;
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub fn validate(fields: &Value) -> Result<()> {
    if let Some(edition) = fields.get("edition").filter(|value| !value.is_null()) {
        let name = edition
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid edition"))?;
        ensure!(
            !name.trim().is_empty()
                && name.chars().count() <= 120
                && !name.chars().any(char::is_control),
            "Invalid edition"
        );
    }
    if let Some(year) = fields.get("year").filter(|value| !value.is_null()) {
        ensure!(
            year.as_u64().is_some_and(|year| (1..=9999).contains(&year)),
            "Invalid movie year"
        );
    }
    if let Some(id) = fields.get("movie_id").filter(|value| !value.is_null()) {
        Uuid::parse_str(
            id.as_str()
                .ok_or_else(|| anyhow::anyhow!("Invalid movie identity"))?,
        )?;
    }
    if let Some(kind) = fields.get("extra_type").filter(|value| !value.is_null()) {
        serde_json::from_value::<ExtraType>(kind.clone())?;
    }
    ensure!(
        fields["edition"].is_null() || fields["extra_type"].is_null(),
        "Extras do not have editions"
    );
    Ok(())
}

fn extra_folder(name: &str) -> Option<ExtraType> {
    match name.to_ascii_lowercase().as_str() {
        "trailers" => Some(ExtraType::Trailer),
        "featurettes" => Some(ExtraType::Featurette),
        "deleted scenes" => Some(ExtraType::DeletedScene),
        "interviews" => Some(ExtraType::Interview),
        "behind the scenes" => Some(ExtraType::BehindTheScenes),
        "scenes" => Some(ExtraType::Scene),
        "samples" => Some(ExtraType::Sample),
        "shorts" => Some(ExtraType::Short),
        "extras" => Some(ExtraType::Other),
        _ => None,
    }
}

pub async fn discover(
    root: &Path,
    media: &Path,
    nfo: Option<Value>,
    cache: &mut HashMap<PathBuf, Option<Value>>,
) -> Result<Option<Value>> {
    let mut payload = nfo.unwrap_or_else(|| json!({"fields":{},"external_ids":{}}));
    let filename = media
        .file_stem()
        .and_then(|value| value.to_str())
        .ok_or_else(|| anyhow::anyhow!("Invalid movie filename"))?;
    if let Some((_, edition)) = filename.split_once("{edition-") {
        let (edition, suffix) = edition
            .split_once('}')
            .ok_or_else(|| anyhow::anyhow!("Unclosed edition"))?;
        ensure!(!suffix.contains("{edition-"), "Duplicate edition");
        if let Some(explicit) = payload["fields"]["edition"].as_str() {
            ensure!(explicit.trim() == edition.trim(), "Conflicting edition");
        }
        payload["fields"]["edition"] = json!(edition.trim());
    }
    let mut parent = media.parent();
    let mut extra = match filename.to_ascii_lowercase().as_str() {
        "trailer" => Some(ExtraType::Trailer),
        "sample" => Some(ExtraType::Sample),
        _ => None,
    };
    let mut depth = 0;
    while let Some(directory) = parent.filter(|path| path.starts_with(root)) {
        ensure!(depth < 64, "Movie directory depth exceeded");
        if directory != root
            && let Some(name) = directory.file_name().and_then(|value| value.to_str())
            && let Some(kind) = extra_folder(name)
        {
            if let Some(current) = extra {
                ensure!(
                    current == kind || kind == ExtraType::Other,
                    "Conflicting extra categories"
                );
            } else {
                extra = Some(kind);
            }
        }
        if !cache.contains_key(directory) {
            cache.insert(
                directory.to_owned(),
                crate::metadata::local::read(root, &directory.join("movie.nfo")).await?,
            );
        }
        if let Some(movie) = cache.get(directory).unwrap() {
            let title = movie["fields"]["title"]
                .as_str()
                .filter(|title| !title.is_empty())
                .ok_or_else(|| anyhow::anyhow!("Movie title required"))?;
            let mut fields = movie["fields"].as_object().unwrap().clone();
            if extra.is_some() {
                fields.remove("title");
                fields.remove("edition");
            }
            fields.extend(payload["fields"].as_object().unwrap().clone());
            payload["fields"] = Value::Object(fields);
            for (namespace, value) in movie["external_ids"].as_object().unwrap() {
                ensure!(value["entity"] == "movie", "Invalid movie identifier");
                if let Some(existing) = payload["external_ids"].get(namespace) {
                    ensure!(existing == value, "Conflicting movie identifier");
                }
                payload["external_ids"][namespace] = value.clone();
            }
            payload["catalog"] = json!({"movie_anchor":crate::security::digest(&directory.to_string_lossy()),"movie_title":title});
            break;
        }
        parent = directory.parent();
        depth += 1;
    }
    if let Some(kind) = extra {
        if let Some(explicit) = payload["fields"]
            .get("extra_type")
            .filter(|value| !value.is_null())
        {
            ensure!(
                *explicit == json!(kind) || kind == ExtraType::Other,
                "Conflicting extra type"
            );
        } else {
            payload["fields"]["extra_type"] = json!(kind);
        }
    }
    validate(&payload["fields"])?;
    Ok((!payload["fields"].as_object().unwrap().is_empty()
        || !payload["external_ids"].as_object().unwrap().is_empty()
        || !payload["catalog"].is_null())
    .then_some(payload))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn movie_mapping_fields_reject_ambiguous_editions_and_invalid_ids() {
        for value in [
            json!({"edition":""}),
            json!({"edition":"x\0"}),
            json!({"movie_id":"bad"}),
            json!({"extra_type":"unknown"}),
            json!({"edition":"Extended","extra_type":"trailer"}),
            json!({"year":10000}),
        ] {
            assert!(validate(&value).is_err());
        }
        assert!(validate(&json!({"edition":"Director's Cut","movie_id":Uuid::new_v4()})).is_ok());
    }
}
