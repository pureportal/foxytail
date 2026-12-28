use serde_json::Value;
use std::collections::HashSet;

const NAME_LIMIT: usize = 80;
const LENGTH_LIMIT: usize = 200;

pub(super) fn known(entity: &str, value: &Value) -> Vec<String> {
    let (title, original, alternatives) = if entity == "movie" {
        ("title", "original_title", "titles")
    } else {
        ("name", "original_name", "results")
    };
    let listed = |values: &Value| values.as_array().cloned().unwrap_or_default();
    let translations = listed(&value["translations"]["translations"])
        .into_iter()
        .map(|translation| translation["data"][title].clone());
    let alternatives = listed(&value["alternative_titles"][alternatives])
        .into_iter()
        .map(|alternative| alternative["title"].clone());
    let mut seen = HashSet::new();
    [value[title].clone(), value[original].clone()]
        .into_iter()
        .chain(translations)
        .chain(alternatives)
        .filter_map(|name| name.as_str().map(|name| name.trim().to_owned()))
        .filter(|name| !name.is_empty() && name.len() <= LENGTH_LIMIT)
        .filter(|name| seen.insert(name.to_lowercase()))
        .take(NAME_LIMIT)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn movies_are_known_by_original_translated_and_alternative_titles() {
        let names = known(
            "movie",
            &json!({
                "title": "Spirited Away",
                "original_title": "千と千尋の神隠し",
                "translations": {"translations": [
                    {"data": {"title": "Chihiros Reise ins Zauberland"}},
                    {"data": {"title": ""}},
                    {"data": {"title": "spirited away"}}
                ]},
                "alternative_titles": {"titles": [{"title": "Sen to Chihiro no Kamikakushi"}]}
            }),
        );
        assert_eq!(
            names,
            [
                "Spirited Away",
                "千と千尋の神隠し",
                "Chihiros Reise ins Zauberland",
                "Sen to Chihiro no Kamikakushi"
            ]
        );
    }

    #[test]
    fn series_use_their_own_field_names() {
        let names = known(
            "tv",
            &json!({
                "name": "Money Heist",
                "original_name": "La casa de papel",
                "translations": {"translations": [{"data": {"name": "Haus des Geldes"}}]},
                "alternative_titles": {"results": [{"title": "The House of Paper"}]}
            }),
        );
        assert_eq!(
            names,
            [
                "Money Heist",
                "La casa de papel",
                "Haus des Geldes",
                "The House of Paper"
            ]
        );
    }
}
