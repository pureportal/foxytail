use axum::{
    body::{Body, to_bytes},
    extract::{MatchedPath, Request, State},
    http::{HeaderMap, Uri, header},
    middleware::Next,
    response::Response,
};
use pureportal_api::api::API_PREFIX;
use serde_json::{Map, Value};
use std::sync::Arc;

#[derive(Clone, Copy)]
enum Direction {
    Request,
    Response,
}

fn is_snake(key: &str) -> bool {
    key.contains('_')
        && key.starts_with(|first: char| first.is_ascii_lowercase())
        && !key.ends_with('_')
        && !key.contains("__")
        && key.chars().all(|character| {
            character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_'
        })
}

fn is_camel(key: &str) -> bool {
    key.starts_with(|first: char| first.is_ascii_lowercase())
        && key.chars().any(|character| character.is_ascii_uppercase())
        && key
            .chars()
            .all(|character| character.is_ascii_alphanumeric())
}

pub(crate) fn camel(key: &str) -> String {
    if !is_snake(key) {
        return key.to_owned();
    }
    let mut renamed = String::with_capacity(key.len());
    let mut upper = false;
    for character in key.chars() {
        if character == '_' {
            upper = true;
        } else if upper {
            renamed.push(character.to_ascii_uppercase());
            upper = false;
        } else {
            renamed.push(character);
        }
    }
    renamed
}

pub(crate) fn snake(key: &str) -> String {
    if !is_camel(key) {
        return key.to_owned();
    }
    let mut renamed = String::with_capacity(key.len() + 4);
    for character in key.chars() {
        if character.is_ascii_uppercase() {
            renamed.push('_');
            renamed.push(character.to_ascii_lowercase());
        } else {
            renamed.push(character);
        }
    }
    renamed
}

pub(crate) fn to_camel(value: Value) -> Value {
    match value {
        Value::Object(object) => Value::Object(
            object
                .into_iter()
                .map(|(key, value)| (camel(&key), to_camel(value)))
                .collect::<Map<String, Value>>(),
        ),
        Value::Array(items) => Value::Array(items.into_iter().map(to_camel).collect()),
        other => other,
    }
}

fn resolve<'a>(document: &'a Value, schema: &'a Value) -> &'a Value {
    match schema
        .get("$ref")
        .and_then(Value::as_str)
        .and_then(|reference| reference.strip_prefix("#/components/schemas/"))
    {
        Some(name) => resolve(document, &document["components"]["schemas"][name]),
        None => schema,
    }
}

fn shapes<'a>(document: &'a Value, schema: &'a Value, found: &mut Vec<&'a Value>) {
    let schema = resolve(document, schema);
    found.push(schema);
    for keyword in ["allOf", "oneOf", "anyOf"] {
        for part in schema
            .get(keyword)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            shapes(document, part, found);
        }
    }
}

fn declared_name(name: &str, key: &str, direction: Direction) -> bool {
    match direction {
        Direction::Request => name == key,
        Direction::Response => name == key || snake(name) == key,
    }
}

fn excluded_by_tag(
    document: &Value,
    shape: &Value,
    object: &Map<String, Value>,
    direction: Direction,
) -> bool {
    let Some(properties) = shape.get("properties").and_then(Value::as_object) else {
        return false;
    };
    properties.iter().any(|(name, schema)| {
        let tag = resolve(document, schema)
            .get("enum")
            .and_then(Value::as_array);
        let Some([tag]) = tag.map(Vec::as_slice) else {
            return false;
        };
        object
            .iter()
            .find(|(key, _)| declared_name(name, key, direction))
            .is_some_and(|(_, value)| value != tag)
    })
}

fn rename(document: &Value, schema: &Value, value: Value, direction: Direction) -> Value {
    let mut found = Vec::new();
    shapes(document, schema, &mut found);
    match value {
        Value::Object(object) => {
            let candidates: Vec<&Value> = found
                .iter()
                .copied()
                .filter(|shape| !excluded_by_tag(document, shape, &object, direction))
                .collect();
            Value::Object(
                object
                    .into_iter()
                    .map(|(key, value)| rename_entry(document, &candidates, key, value, direction))
                    .collect(),
            )
        }
        Value::Array(items) => match found.iter().find_map(|shape| shape.get("items")) {
            Some(child) => Value::Array(
                items
                    .into_iter()
                    .map(|item| rename(document, child, item, direction))
                    .collect(),
            ),
            None => Value::Array(items),
        },
        other => other,
    }
}

fn rename_entry(
    document: &Value,
    candidates: &[&Value],
    key: String,
    value: Value,
    direction: Direction,
) -> (String, Value) {
    let declared = candidates.iter().find_map(|shape| {
        shape
            .get("properties")?
            .as_object()?
            .iter()
            .find(|(name, _)| declared_name(name, &key, direction))
    });
    if let Some((name, child)) = declared {
        let renamed = match direction {
            Direction::Request => snake(name),
            Direction::Response => name.clone(),
        };
        return (renamed, rename(document, child, value, direction));
    }
    match candidates.iter().find_map(|shape| {
        shape
            .get("additionalProperties")
            .filter(|schema| schema.is_object())
    }) {
        Some(child) => {
            let value = rename(document, child, value, direction);
            (key, value)
        }
        None => (key, value),
    }
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("application/json"))
}

fn snake_query(uri: &Uri) -> Option<Uri> {
    let query = uri.query()?;
    let pairs: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes())
        .map(|(key, value)| (snake(&key), value.into_owned()))
        .collect();
    let query = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(pairs)
        .finish();
    format!("{}?{query}", uri.path()).parse().ok()
}

async fn renamed_body(
    document: &Value,
    schema: Option<&Value>,
    body: Body,
    direction: Direction,
) -> Body {
    let Some(schema) = schema else {
        return body;
    };
    let Ok(bytes) = to_bytes(body, usize::MAX).await else {
        return Body::empty();
    };
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(value) => Body::from(rename(document, schema, value, direction).to_string()),
        Err(_) => Body::from(bytes),
    }
}

fn json_schema(content: &Value) -> Option<&Value> {
    content
        .get("content")?
        .get("application/json")?
        .get("schema")
}

pub(crate) async fn translate(
    State(document): State<Arc<Value>>,
    request: Request,
    next: Next,
) -> Response {
    let operation = request
        .extensions()
        .get::<MatchedPath>()
        .and_then(|path| path.as_str().strip_prefix(API_PREFIX))
        .and_then(|path| document["paths"].get(path))
        .and_then(|item| item.get(request.method().as_str().to_ascii_lowercase()));
    let Some(operation) = operation else {
        return next.run(request).await;
    };
    let (mut parts, body) = request.into_parts();
    if let Some(uri) = snake_query(&parts.uri) {
        parts.uri = uri;
    }
    let body = if is_json(&parts.headers) {
        parts.headers.remove(header::CONTENT_LENGTH);
        let schema = operation.get("requestBody").and_then(json_schema);
        renamed_body(&document, schema, body, Direction::Request).await
    } else {
        body
    };
    let response = next.run(Request::from_parts(parts, body)).await;
    if !is_json(response.headers()) {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    parts.headers.remove(header::CONTENT_LENGTH);
    let schema = operation
        .get("responses")
        .and_then(|responses| responses.get(parts.status.as_str()))
        .and_then(json_schema);
    let body = renamed_body(&document, schema, body, Direction::Response).await;
    Response::from_parts(parts, body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn document() -> Value {
        json!({"components": {"schemas": {
            "Entry": {"type": "object", "properties": {"createdAt": {"type": "string"}}},
            "Record": {"type": "object", "properties": {
                "episodeSummary": {"type": "object", "properties": {"totalCount": {"type": "integer"}}},
                "fields": {"type": "object", "additionalProperties": {"type": "object", "properties": {"sourceName": {"type": "string"}}}},
                "items": {"type": "array", "items": {"$ref": "#/components/schemas/Entry"}},
                "extra": {}
            }},
            "Change": {"oneOf": [
                {"type": "object", "properties": {"type": {"type": "string", "enum": ["moved"]}, "toPath": {"type": "string"}}},
                {"type": "object", "properties": {"type": {"type": "string", "enum": ["renamed"]}, "newName": {"type": "string"}}}
            ]}
        }}})
    }

    #[test]
    fn renames_field_names_both_ways() {
        assert_eq!(camel("next_search_at"), "nextSearchAt");
        assert_eq!(camel("h264_level"), "h264Level");
        assert_eq!(snake("nextSearchAt"), "next_search_at");
        assert_eq!(snake("h264Level"), "h264_level");
        for key in ["id", "en-US", "_private", "pt_BR", "a__b"] {
            assert_eq!(camel(key), key);
        }
        for key in ["id", "en-US", "pt_BR", "ABC"] {
            assert_eq!(snake(key), key);
        }
    }

    #[test]
    fn renames_declared_properties_and_keeps_map_keys() {
        let document = document();
        let schema = json!({"$ref": "#/components/schemas/Record"});
        let response = json!({
            "episode_summary": {"total_count": 1},
            "fields": {"release_date": {"source_name": "tmdb"}},
            "items": [{"created_at": "a_b"}],
            "extra": {"free_form": 1}
        });
        let camel = rename(&document, &schema, response.clone(), Direction::Response);
        assert_eq!(
            camel,
            json!({
                "episodeSummary": {"totalCount": 1},
                "fields": {"release_date": {"sourceName": "tmdb"}},
                "items": [{"createdAt": "a_b"}],
                "extra": {"free_form": 1}
            })
        );
        assert_eq!(
            rename(&document, &schema, camel, Direction::Request),
            response
        );
    }

    #[test]
    fn follows_the_tagged_variant() {
        let document = document();
        let schema = json!({"$ref": "#/components/schemas/Change"});
        assert_eq!(
            rename(
                &document,
                &schema,
                json!({"type": "renamed", "new_name": "a", "to_path": "b"}),
                Direction::Response
            ),
            json!({"type": "renamed", "newName": "a", "to_path": "b"})
        );
    }
}
